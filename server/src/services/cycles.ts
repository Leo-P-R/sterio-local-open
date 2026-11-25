/**
 * Service métier — cycles de stérilisation (PRD §6.5, §6.1, §7).
 *
 * Règles centralisées :
 * - identifiants uniques `AAAAMMJJ-SXX-CCC-NN` pour les cycles conformes ;
 * - gel des noms, catégories et DLU à la validation ;
 * - mise à jour du compteur du stérilisateur à la création (tout statut) ;
 * - aucune instance pour non_conforme ni test ;
 * - liste filtrée / stats du mois (M5) ;
 * - modification libre : recalcul des identifiants si la charge change (PRD §7.6) ;
 * - suppression complète (instances + objets de stockage du cycle).
 */

import { and, eq, inArray } from 'drizzle-orm';
import type {
  CreateCycleInput,
  CreateCycleItemInput,
  Cycle,
  CycleItem,
  CycleStatus,
  SterilizedInstance,
  UpdateCycleInput,
} from '@sterio/shared';
import {
  chargeSignature,
  MAX_CYCLE_ITEM_LINES,
  MAX_CYCLE_ITEM_QUANTITY,
  MAX_CYCLE_TOTAL_DEVICES,
} from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import {
  cycleItems,
  cycles,
  devices,
  operators,
  sterilizedInstances,
  sterilizers,
} from '../db/schema.js';
import {
  AppError,
  isUniqueConstraintError,
  UNIQUE_ID_CONFLICT_MESSAGE,
} from '../errors.js';
import { computeDluDate, nowIso, requireCycleDate } from '../utils/dates.js';
import { buildUniqueId } from '../utils/uniqueId.js';
import { requireNonEmptyName } from '../utils/validation.js';
import { deleteCycleStoredObjects } from './attachments.js';
import { nullTraceabilityLinksForInstances } from './traceability-dossiers.js';

export {
  currentMonthDateBounds,
  getCurrentMonthStats,
  listCycles,
} from './cycles-list.js';

/** Message d’erreur lorsque le numéro de cycle n’excède pas le compteur (PRD §7.2). */
export function cycleNumberTooLowMessage(currentCounter: number): string {
  return `Le numéro de cycle doit être strictement supérieur au compteur actuel (${currentCounter}). Pour corriger le compteur, utilisez le module Stérilisateurs.`;
}

/** Réexport pour compatibilité des tests et appels existants. */
export { chargeSignature } from '@sterio/shared';

/** Vérifie qu’un numéro de cycle est un entier strictement positif. */
function requirePositiveCycleNumber(value: unknown): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(
      'Le numéro de cycle doit être un entier strictement positif.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return num;
}

/** Vérifie qu’un identifiant de ressource est un entier positif. */
function requirePositiveId(value: unknown, label: string): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(`${label} invalide.`, 400, 'VALIDATION_ERROR');
  }
  return num;
}

/**
 * Détermine le statut final à partir des entrées utilisateur.
 */
function resolveStatus(input: {
  mode?: 'normal' | 'test';
  checklistValidated: boolean;
}): CycleStatus {
  if (input.mode === 'test') {
    return 'test';
  }
  return input.checklistValidated ? 'conforme' : 'non_conforme';
}

/**
 * Charge un cycle complet avec items et instances, ou lève une 404.
 */
export async function getCycleById(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Cycle> {
  const [row] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.userId, userId), eq(cycles.id, id)));
  if (!row) {
    throw new AppError('Cycle introuvable.', 404, 'NOT_FOUND');
  }

  const [sterilizer] = await db
    .select()
    .from(sterilizers)
    .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, row.sterilizerId)));
  const [operator] = await db
    .select()
    .from(operators)
    .where(and(eq(operators.userId, userId), eq(operators.id, row.operatorId)));

  const itemRows = await db
    .select()
    .from(cycleItems)
    .where(and(eq(cycleItems.userId, userId), eq(cycleItems.cycleId, id)));

  // Une seule requête pour toutes les instances de la charge (évite N+1).
  const instancesByItemId = new Map<
    number,
    (typeof sterilizedInstances.$inferSelect)[]
  >();

  if (itemRows.length > 0) {
    const itemIds = itemRows.map((item) => item.id);
    const allInstanceRows = await db
      .select()
      .from(sterilizedInstances)
      .where(
        and(
          eq(sterilizedInstances.userId, userId),
          inArray(sterilizedInstances.cycleItemId, itemIds),
        ),
      );

    for (const inst of allInstanceRows) {
      const bucket = instancesByItemId.get(inst.cycleItemId) ?? [];
      bucket.push(inst);
      instancesByItemId.set(inst.cycleItemId, bucket);
    }
  }

  const items: CycleItem[] = itemRows.map((item) => {
    const instanceRows = (instancesByItemId.get(item.id) ?? []).sort(
      (a, b) => a.sequenceNumber - b.sequenceNumber,
    );

    const instances: SterilizedInstance[] = instanceRows.map((inst) => ({
      id: inst.id,
      sequenceNumber: inst.sequenceNumber,
      uniqueId: inst.uniqueId,
    }));

    return {
      id: item.id,
      deviceId: item.deviceId,
      deviceNameFrozen: item.deviceNameFrozen,
      deviceCategoryFrozen: item.deviceCategoryFrozen,
      dluDaysFrozen: item.dluDaysFrozen,
      dluDateFrozen: item.dluDateFrozen,
      quantity: item.quantity,
      instances,
    };
  });

  return {
    id: row.id,
    cycleDate: row.cycleDate,
    cycleNumber: row.cycleNumber,
    sterilizerId: row.sterilizerId,
    sterilizerName: sterilizer?.name ?? '—',
    sterilizerShortCode: sterilizer?.shortCode ?? '—',
    operatorId: row.operatorId,
    operatorName: operator?.name ?? '—',
    status: row.status as CycleStatus,
    checklistValidated: row.checklistValidated,
    nonconformityReason: row.nonconformityReason,
    items,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Crée un cycle de stérilisation de façon transactionnelle (cœur métier M3).
 *
 * - Conforme : charge + instances + identifiants uniques ;
 * - Non conforme : charge conservée, motif requis, pas d’instances ;
 * - Test : sans charge, compteur mis à jour.
 */
export async function createCycle(
  db: SterioDb,
  userId: number,
  input: CreateCycleInput,
): Promise<Cycle> {
  const cycleDate = requireCycleDate(input.cycleDate);
  const cycleNumber = requirePositiveCycleNumber(input.cycleNumber);
  const sterilizerId = requirePositiveId(input.sterilizerId, 'Stérilisateur');
  const operatorId = requirePositiveId(input.operatorId, 'Opérateur');
  const status = resolveStatus(input);

  const [sterilizer] = await db
    .select()
    .from(sterilizers)
    .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, sterilizerId)));
  if (!sterilizer) {
    throw new AppError('Stérilisateur introuvable.', 404, 'NOT_FOUND');
  }
  if (sterilizer.archived) {
    throw new AppError(
      'Ce stérilisateur est archivé et ne peut pas être utilisé.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const [operator] = await db
    .select()
    .from(operators)
    .where(and(eq(operators.userId, userId), eq(operators.id, operatorId)));
  if (!operator) {
    throw new AppError('Opérateur introuvable.', 404, 'NOT_FOUND');
  }
  if (operator.archived) {
    throw new AppError(
      'Cet opérateur est archivé et ne peut pas être utilisé.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const rawItems = input.items ?? [];
  let nonconformityReason: string | null = null;

  if (status === 'non_conforme') {
    nonconformityReason = requireNonEmptyName(
      input.nonconformityReason ?? '',
      'Le motif de non-conformité',
    );
  }

  // Même normalisation que l’édition (refus test avec charge, archivés, limites).
  const normalizedItems = await normalizeChargeItems(db, userId, rawItems, status);

  const checklistValidated = status === 'conforme';

  let cycleId: number;
  try {
    cycleId = await db.transaction(async (tx) => {
      const [freshSterilizer] = await tx
        .select()
        .from(sterilizers)
        .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, sterilizerId)));

      if (!freshSterilizer) {
        throw new AppError('Stérilisateur introuvable.', 404, 'NOT_FOUND');
      }

      if (cycleNumber <= freshSterilizer.currentCycleNumber) {
        throw new AppError(
          cycleNumberTooLowMessage(freshSterilizer.currentCycleNumber),
          400,
          'VALIDATION_ERROR',
        );
      }

      const [insertedCycle] = await tx
      .insert(cycles)
      .values({
        userId,
        cycleDate,
        cycleNumber,
        sterilizerId,
        operatorId,
        status,
        checklistValidated,
        nonconformityReason,
      })
      .returning({ id: cycles.id });

    let globalSequence = 0;

    for (const item of normalizedItems) {
      const [device] = await tx
        .select()
        .from(devices)
        .where(and(eq(devices.userId, userId), eq(devices.id, item.deviceId)));
      if (!device) {
        throw new AppError('Dispositif introuvable.', 404, 'NOT_FOUND');
      }

      const dluDateFrozen = computeDluDate(cycleDate, device.dluDays);

      const [insertedItem] = await tx
        .insert(cycleItems)
        .values({
          userId,
          cycleId: insertedCycle.id,
          deviceId: device.id,
          deviceNameFrozen: device.name,
          deviceCategoryFrozen: device.category,
          dluDaysFrozen: device.dluDays,
          dluDateFrozen,
          quantity: item.quantity,
        })
        .returning({ id: cycleItems.id });

      if (status === 'conforme') {
        for (let i = 0; i < item.quantity; i += 1) {
          globalSequence += 1;
          const uniqueId = buildUniqueId(
            cycleDate,
            sterilizer.shortCode,
            cycleNumber,
            globalSequence,
          );
          await tx.insert(sterilizedInstances)
            .values({
              userId,
              cycleItemId: insertedItem.id,
              sequenceNumber: globalSequence,
              uniqueId,
            });
        }
      }
    }

    await tx.update(sterilizers)
      .set({ currentCycleNumber: cycleNumber, updatedAt: nowIso() })
      .where(
        and(eq(sterilizers.userId, userId), eq(sterilizers.id, sterilizerId)),
      );

    return insertedCycle.id;
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(UNIQUE_ID_CONFLICT_MESSAGE, 409, 'CONFLICT');
    }
    throw error;
  }

  return await getCycleById(db, userId, cycleId);
}

/**
 * Valide et normalise les lignes de charge d’un cycle (création ou édition).
 * @param existingDeviceIds — en édition, dispositifs déjà présents (archivage toléré).
 */
async function normalizeChargeItems(
  db: SterioDb,
  userId: number,
  rawItems: CreateCycleItemInput[],
  status: CycleStatus,
  existingDeviceIds?: ReadonlySet<number>,
): Promise<{ deviceId: number; quantity: number }[]> {
  const isTest = status === 'test';

  if (isTest) {
    if (rawItems.length > 0) {
      throw new AppError(
        'Un cycle de test ne doit pas contenir de dispositifs.',
        400,
        'VALIDATION_ERROR',
      );
    }
    return [];
  }

  if (rawItems.length === 0) {
    throw new AppError(
      'La charge doit contenir au moins un dispositif.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const normalizedItems: { deviceId: number; quantity: number }[] = [];
  const seenDeviceIds = new Set<number>();

  for (const item of rawItems) {
    const deviceId = requirePositiveId(item.deviceId, 'Dispositif');
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new AppError(
        'Chaque dispositif doit avoir une quantité entière strictement positive.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (seenDeviceIds.has(deviceId)) {
      throw new AppError(
        'Un même dispositif ne peut apparaître qu’une seule fois dans la charge.',
        400,
        'VALIDATION_ERROR',
      );
    }
    seenDeviceIds.add(deviceId);

    const [device] = await db
      .select()
      .from(devices)
      .where(and(eq(devices.userId, userId), eq(devices.id, deviceId)));
    if (!device) {
      throw new AppError(`Dispositif introuvable (id ${deviceId}).`, 404, 'NOT_FOUND');
    }
    // Un dispositif archivé ne peut être ajouté que s’il était déjà dans la charge.
    if (device.archived && !existingDeviceIds?.has(deviceId)) {
      throw new AppError(
        `Le dispositif « ${device.name} » est archivé et ne peut pas être ajouté.`,
        400,
        'VALIDATION_ERROR',
      );
    }

    normalizedItems.push({ deviceId, quantity });
  }

  if (normalizedItems.length > MAX_CYCLE_ITEM_LINES) {
    throw new AppError(
      `La charge ne peut pas contenir plus de ${MAX_CYCLE_ITEM_LINES} types de dispositifs distincts.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  let totalQuantity = 0;
  for (const item of normalizedItems) {
    if (item.quantity > MAX_CYCLE_ITEM_QUANTITY) {
      throw new AppError(
        `La quantité par dispositif ne peut pas dépasser ${MAX_CYCLE_ITEM_QUANTITY}.`,
        400,
        'VALIDATION_ERROR',
      );
    }
    totalQuantity += item.quantity;
  }

  if (totalQuantity > MAX_CYCLE_TOTAL_DEVICES) {
    throw new AppError(
      `Le total de la charge ne peut pas dépasser ${MAX_CYCLE_TOTAL_DEVICES} dispositifs.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  return normalizedItems;
}

/**
 * Exécuteur Drizzle utilisable hors ou dans une transaction.
 * Évite l’incompatibilité de typage `SterioDb` vs `SQLiteTransaction`.
 */
type DbLike = {
  select: SterioDb['select'];
  insert: SterioDb['insert'];
  delete: SterioDb['delete'];
  update: SterioDb['update'];
};

/**
 * Insère les lignes de charge et, si conforme, les exemplaires avec identifiants.
 * À appeler à l’intérieur d’une transaction.
 */
async function insertChargeAndInstances(
  tx: DbLike,
  userId: number,
  params: {
    cycleId: number;
    cycleDate: string;
    cycleNumber: number;
    sterilizerShortCode: string;
    status: CycleStatus;
    normalizedItems: { deviceId: number; quantity: number }[];
  },
): Promise<void> {
  let globalSequence = 0;

  for (const item of params.normalizedItems) {
    const [device] = await tx
      .select()
      .from(devices)
      .where(and(eq(devices.userId, userId), eq(devices.id, item.deviceId)));
    if (!device) {
      throw new AppError('Dispositif introuvable.', 404, 'NOT_FOUND');
    }

    const dluDateFrozen = computeDluDate(params.cycleDate, device.dluDays);

    const [insertedItem] = await tx
      .insert(cycleItems)
      .values({
        userId,
        cycleId: params.cycleId,
        deviceId: device.id,
        deviceNameFrozen: device.name,
        deviceCategoryFrozen: device.category,
        dluDaysFrozen: device.dluDays,
        dluDateFrozen,
        quantity: item.quantity,
      })
      .returning({ id: cycleItems.id });

    if (params.status === 'conforme') {
      for (let i = 0; i < item.quantity; i += 1) {
        globalSequence += 1;
        const uniqueId = buildUniqueId(
          params.cycleDate,
          params.sterilizerShortCode,
          params.cycleNumber,
          globalSequence,
        );
        await tx.insert(sterilizedInstances)
          .values({
            userId,
            cycleItemId: insertedItem.id,
            sequenceNumber: globalSequence,
            uniqueId,
          });
      }
    }
  }
}

/**
 * Supprime toutes les lignes de charge d’un cycle (cascade instances).
 */
async function deleteCycleItems(
  tx: DbLike,
  userId: number,
  cycleId: number,
): Promise<void> {
  await tx
    .delete(cycleItems)
    .where(and(eq(cycleItems.userId, userId), eq(cycleItems.cycleId, cycleId)));
}

/**
 * Modifie un cycle existant (PRD §7.6).
 *
 * - Champs simples toujours modifiables ;
 * - Pas de contrôle « strictement supérieur au compteur » (réservé à la création) ;
 * - Si la charge change : anciennes instances / items supprimés, nouveaux générés
 *   transactionnellement (collision → 409).
 */
export async function updateCycle(
  db: SterioDb,
  userId: number,
  id: number,
  input: UpdateCycleInput,
): Promise<Cycle> {
  const [existing] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.userId, userId), eq(cycles.id, id)));
  if (!existing) {
    throw new AppError('Cycle introuvable.', 404, 'NOT_FOUND');
  }

  const cycleDate = requireCycleDate(input.cycleDate);
  const cycleNumber = requirePositiveCycleNumber(input.cycleNumber);
  const sterilizerId = requirePositiveId(input.sterilizerId, 'Stérilisateur');
  const operatorId = requirePositiveId(input.operatorId, 'Opérateur');
  const status = resolveStatus(input);
  const checklistValidated = status === 'conforme';

  let nonconformityReason: string | null = null;
  if (status === 'non_conforme') {
    nonconformityReason = requireNonEmptyName(
      input.nonconformityReason ?? '',
      'Le motif de non-conformité',
    );
  }

  const [sterilizer] = await db
    .select()
    .from(sterilizers)
    .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, sterilizerId)));
  if (!sterilizer) {
    throw new AppError('Stérilisateur introuvable.', 404, 'NOT_FOUND');
  }
  if (sterilizer.archived) {
    throw new AppError(
      'Ce stérilisateur est archivé et ne peut pas être utilisé.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const [operator] = await db
    .select()
    .from(operators)
    .where(and(eq(operators.userId, userId), eq(operators.id, operatorId)));
  if (!operator) {
    throw new AppError('Opérateur introuvable.', 404, 'NOT_FOUND');
  }
  if (operator.archived) {
    throw new AppError(
      'Cet opérateur est archivé et ne peut pas être utilisé.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const currentItems = await db
    .select({
      deviceId: cycleItems.deviceId,
      quantity: cycleItems.quantity,
    })
    .from(cycleItems)
    .where(and(eq(cycleItems.userId, userId), eq(cycleItems.cycleId, id)));

  const existingDeviceIds = new Set(currentItems.map((item) => item.deviceId));
  const normalizedItems = await normalizeChargeItems(
    db,
    userId,
    input.items ?? [],
    status,
    existingDeviceIds,
  );

  const chargeChanged =
    chargeSignature(currentItems) !== chargeSignature(normalizedItems);

  const dateChanged = existing.cycleDate !== cycleDate;
  const cycleNumberChanged = existing.cycleNumber !== cycleNumber;
  const sterilizerIdChanged = existing.sterilizerId !== sterilizerId;
  /** Composants de l’identifiant AAAAMMJJ-SXX-CCC-NN : régénération si l’un change. */
  const idsNeedRebuild =
    dateChanged || cycleNumberChanged || sterilizerIdChanged;

  const statusFlippedConformity =
    (status === 'conforme' && existing.status !== 'conforme') ||
    (status !== 'conforme' && existing.status === 'conforme');

  // Rebuild complet (items + instances) si la charge change ou si le statut bascule.
  const needsFullRebuild = chargeChanged || statusFlippedConformity;

  try {
    await db.transaction(async (tx) => {
      await tx.update(cycles)
        .set({
          cycleDate,
          cycleNumber,
          sterilizerId,
          operatorId,
          status,
          checklistValidated,
          nonconformityReason,
          updatedAt: nowIso(),
        })
        .where(and(eq(cycles.userId, userId), eq(cycles.id, id)));

      if (needsFullRebuild) {
        await deleteCycleItems(tx, userId, id);
        await insertChargeAndInstances(tx, userId, {
          cycleId: id,
          cycleDate,
          cycleNumber,
          sterilizerShortCode: sterilizer.shortCode,
          status,
          normalizedItems,
        });
      } else if (idsNeedRebuild) {
        /**
         * Changement de date, n° de cycle ou stérilisateur sans modification de charge :
         * - recalcule dluDateFrozen uniquement si la date change (gel catalogue conservé) ;
         * - régénère les identifiants si conforme (AAAAMMJJ-SXX-CCC-NN aligné au cycle).
         * L’UI doit avertir que les étiquettes déjà imprimées ne sont plus valables.
         */
        const itemRows = await tx
          .select()
          .from(cycleItems)
          .where(and(eq(cycleItems.userId, userId), eq(cycleItems.cycleId, id)));

        for (const item of itemRows) {
          if (dateChanged) {
            await tx.update(cycleItems)
              .set({
                dluDateFrozen: computeDluDate(cycleDate, item.dluDaysFrozen),
                updatedAt: nowIso(),
              })
              .where(
                and(eq(cycleItems.userId, userId), eq(cycleItems.id, item.id)),
              );
          }

          // Supprime les anciennes instances (cascade non applicable ici : on cible l’item).
          const doomedInstances = await tx
            .select({ id: sterilizedInstances.id })
            .from(sterilizedInstances)
            .where(
              and(
                eq(sterilizedInstances.userId, userId),
                eq(sterilizedInstances.cycleItemId, item.id),
              ),
            );
          await nullTraceabilityLinksForInstances(
            tx,
            userId,
            doomedInstances.map((row) => row.id),
          );
          await tx.delete(sterilizedInstances).where(
            and(
              eq(sterilizedInstances.userId, userId),
              eq(sterilizedInstances.cycleItemId, item.id),
            ),
          );
        }

        if (status === 'conforme') {
          let globalSequence = 0;
          for (const item of itemRows) {
            for (let i = 0; i < item.quantity; i += 1) {
              globalSequence += 1;
              const uniqueId = buildUniqueId(
                cycleDate,
                sterilizer.shortCode,
                cycleNumber,
                globalSequence,
              );
              await tx.insert(sterilizedInstances)
                .values({
                  userId,
                  cycleItemId: item.id,
                  sequenceNumber: globalSequence,
                  uniqueId,
                });
            }
          }
        }
      }

      /**
       * Synchronisation du compteur à l’édition (règle produit M5) :
       * compteur du stérilisateur cible = max(compteur actuel, numéro du cycle édité).
       * On ne décrémente jamais un compteur : il reflète la machine physique ;
       * une correction de saisie ne le fait pas régresser (correction manuelle
       * possible dans le module Stérilisateurs).
       */
      const [freshTarget] = await tx
        .select()
        .from(sterilizers)
        .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, sterilizerId)));
      if (freshTarget) {
        const nextCounter = Math.max(freshTarget.currentCycleNumber, cycleNumber);
        if (nextCounter !== freshTarget.currentCycleNumber) {
          await tx.update(sterilizers)
            .set({ currentCycleNumber: nextCounter, updatedAt: nowIso() })
            .where(
              and(
                eq(sterilizers.userId, userId),
                eq(sterilizers.id, sterilizerId),
              ),
            );
        }
      }
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(UNIQUE_ID_CONFLICT_MESSAGE, 409, 'CONFLICT');
    }
    throw error;
  }

  return await getCycleById(db, userId, id);
}

/**
 * Supprime un cycle, ses instances et ses pièces jointes (métadonnées + objets).
 * Ordre : objets d’abord, puis SQL — si le driver échoue, la ligne cycle reste (reprise).
 */
export async function deleteCycle(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.userId, userId), eq(cycles.id, id)));
  if (!existing) {
    throw new AppError('Cycle introuvable.', 404, 'NOT_FOUND');
  }

  // Objets d’abord (préfixe cycle), puis SQL : un échec driver n’efface pas le cycle.
  await deleteCycleStoredObjects(userId, id);

  const doomedInstances = await db
    .select({ id: sterilizedInstances.id })
    .from(sterilizedInstances)
    .innerJoin(cycleItems, eq(sterilizedInstances.cycleItemId, cycleItems.id))
    .where(and(eq(cycleItems.userId, userId), eq(cycleItems.cycleId, id)));
  await nullTraceabilityLinksForInstances(
    db,
    userId,
    doomedInstances.map((row) => row.id),
  );

  await db.delete(cycles).where(and(eq(cycles.userId, userId), eq(cycles.id, id)));
}
