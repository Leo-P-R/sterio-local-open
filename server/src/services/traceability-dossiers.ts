/**
 * Service métier — dossiers de traçabilité patient (PRD §6.7).
 *
 * Création one-shot avec figage des exemplaires, historique listable,
 * suppression. Pas d’édition (recommencer en cas d’erreur).
 */

import { and, count, desc, eq, inArray, like, or } from 'drizzle-orm';
import {
  todayIsoDateLocal,
  type CreateTraceabilityDossierInput,
  type CycleStatus,
  type TraceabilityDossier,
  type TraceabilityDossierItem,
  type TraceabilityDossierListFilters,
  type TraceabilityDossierListItem,
  type TraceabilityDossierListResponse,
} from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import {
  traceabilityDossierItems,
  traceabilityDossiers,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { formatCycleDateSegment, requireIsoDate } from '../utils/dates.js';
import { requireNonEmptyName } from '../utils/validation.js';
import { loadInstancesForDossierFreeze } from './sterilized-instances.js';

type DbExecutor = Pick<SterioDb, 'update'>;

/**
 * Détache les dossiers de traçabilité avant suppression d'exemplaires.
 * Nécessaire avec les FK composites tenant-parent (PGlite ne gère pas toujours SET NULL).
 */
export async function nullTraceabilityLinksForInstances(
  db: DbExecutor,
  userId: number,
  instanceIds: number[],
): Promise<void> {
  if (instanceIds.length === 0) {
    return;
  }
  await db
    .update(traceabilityDossierItems)
    .set({ sterilizedInstanceId: null })
    .where(
      and(
        eq(traceabilityDossierItems.userId, userId),
        inArray(traceabilityDossierItems.sterilizedInstanceId, instanceIds),
      ),
    );
}

/** Longueur max des champs patient. */
const PATIENT_NAME_MAX_LENGTH = 100;
/** Taille de page par défaut / max pour la liste. */
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/**
 * Projette une ligne item SQLite vers le contrat API.
 */
function toItem(
  row: typeof traceabilityDossierItems.$inferSelect,
): TraceabilityDossierItem {
  return {
    id: row.id,
    sterilizedInstanceId: row.sterilizedInstanceId,
    uniqueIdFrozen: row.uniqueIdFrozen,
    deviceNameFrozen: row.deviceNameFrozen,
    deviceCategoryFrozen: row.deviceCategoryFrozen,
    dluDateFrozen: row.dluDateFrozen,
    cycleDateFrozen: row.cycleDateFrozen,
    cycleNumberFrozen: row.cycleNumberFrozen,
    sterilizerNameFrozen: row.sterilizerNameFrozen,
    sterilizerShortCodeFrozen: row.sterilizerShortCodeFrozen,
    operatorNameFrozen: row.operatorNameFrozen,
    cycleStatusFrozen: row.cycleStatusFrozen as CycleStatus,
    sortOrder: row.sortOrder,
  };
}

/**
 * Charge le détail complet d’un dossier (items triés par sort_order).
 */
export async function getTraceabilityDossierById(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<TraceabilityDossier> {
  const [row] = await db
    .select()
    .from(traceabilityDossiers)
    .where(and(eq(traceabilityDossiers.userId, userId), eq(traceabilityDossiers.id, id)));

  if (!row) {
    throw new AppError('Dossier de traçabilité introuvable.', 404, 'NOT_FOUND');
  }

  const itemRows = (await db
    .select()
    .from(traceabilityDossierItems)
    .where(
      and(
        eq(traceabilityDossierItems.userId, userId),
        eq(traceabilityDossierItems.dossierId, id),
      ),
    ))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    id: row.id,
    dossierCode: row.dossierCode,
    patientLastName: row.patientLastName,
    patientFirstName: row.patientFirstName,
    patientBirthDate: row.patientBirthDate,
    items: itemRows.map(toItem),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Liste paginée des dossiers (récent → ancien) avec recherche libre.
 */
export async function listTraceabilityDossiers(
  db: SterioDb,
  userId: number,
  filters: TraceabilityDossierListFilters = {},
): Promise<TraceabilityDossierListResponse> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, filters.pageSize ?? DEFAULT_PAGE_SIZE),
  );
  const q = filters.q?.trim() ?? '';

  const userFilter = eq(traceabilityDossiers.userId, userId);
  const whereClause = q
    ? and(userFilter, or(
        like(traceabilityDossiers.dossierCode, `%${q.replace(/[%_\\]/g, '\\$&')}%`),
        like(
          traceabilityDossiers.patientLastName,
          `%${q.replace(/[%_\\]/g, '\\$&')}%`,
        ),
        like(
          traceabilityDossiers.patientFirstName,
          `%${q.replace(/[%_\\]/g, '\\$&')}%`,
        ),
      ))
    : userFilter;

  const [totalRow] = whereClause
    ? await db
        .select({ value: count() })
        .from(traceabilityDossiers)
        .where(whereClause)
    : await db.select({ value: count() }).from(traceabilityDossiers);
  const total = totalRow?.value ?? 0;

  const offset = (page - 1) * pageSize;
  const dossierRows = whereClause
    ? await db
        .select()
        .from(traceabilityDossiers)
        .where(whereClause)
        .orderBy(desc(traceabilityDossiers.createdAt), desc(traceabilityDossiers.id))
        .limit(pageSize)
        .offset(offset)
    : await db
        .select()
        .from(traceabilityDossiers)
        .orderBy(desc(traceabilityDossiers.createdAt), desc(traceabilityDossiers.id))
        .limit(pageSize)
        .offset(offset);

  const dossierIds = dossierRows.map((row) => row.id);
  const itemCountByDossierId = new Map<number, number>();

  if (dossierIds.length > 0) {
    const countRows = await db
      .select({
        dossierId: traceabilityDossierItems.dossierId,
        value: count(),
      })
      .from(traceabilityDossierItems)
      .where(
        and(
          eq(traceabilityDossierItems.userId, userId),
          inArray(traceabilityDossierItems.dossierId, dossierIds),
        ),
      )
      .groupBy(traceabilityDossierItems.dossierId);

    for (const countRow of countRows) {
      itemCountByDossierId.set(countRow.dossierId, countRow.value);
    }
  }

  const items: TraceabilityDossierListItem[] = dossierRows.map((row) => ({
    id: row.id,
    dossierCode: row.dossierCode,
    patientLastName: row.patientLastName,
    patientFirstName: row.patientFirstName,
    patientBirthDate: row.patientBirthDate,
    itemCount: itemCountByDossierId.get(row.id) ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));

  return { items, total, page, pageSize };
}

/**
 * Attribue le prochain code `DT-AAAAMMJJ-NNN` pour la date locale du jour.
 * Doit être appelé dans une transaction (évite les collisions).
 */
export async function allocateDossierCode(
  db: SterioDb,
  userId: number,
  localDateIso: string,
): Promise<string> {
  const dateSegment = formatCycleDateSegment(localDateIso);
  const prefix = `DT-${dateSegment}-`;

  const existing = await db
    .select({ dossierCode: traceabilityDossiers.dossierCode })
    .from(traceabilityDossiers)
    .where(and(eq(traceabilityDossiers.userId, userId), like(traceabilityDossiers.dossierCode, `${prefix}%`)));

  let maxSeq = 0;
  for (const row of existing) {
    const suffix = row.dossierCode.slice(prefix.length);
    const n = Number(suffix);
    if (Number.isInteger(n) && n > maxSeq) {
      maxSeq = n;
    }
  }

  const next = maxSeq + 1;
  const seqPart = String(next).padStart(3, '0');
  return `${prefix}${seqPart}`;
}

/**
 * Normalise et valide le corps de création.
 */
function normalizeCreateInput(input: CreateTraceabilityDossierInput): {
  patientLastName: string;
  patientFirstName: string;
  patientBirthDate: string;
  uniqueIds: string[];
} {
  const patientLastName = requireNonEmptyName(input.patientLastName, 'Le nom');
  const patientFirstName = requireNonEmptyName(
    input.patientFirstName,
    'Le prénom',
  );
  if (patientLastName.length > PATIENT_NAME_MAX_LENGTH) {
    throw new AppError(
      `Le nom ne doit pas dépasser ${PATIENT_NAME_MAX_LENGTH} caractères.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  if (patientFirstName.length > PATIENT_NAME_MAX_LENGTH) {
    throw new AppError(
      `Le prénom ne doit pas dépasser ${PATIENT_NAME_MAX_LENGTH} caractères.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  // Format calendaire uniquement — pas de règle « pas dans le futur » (décision PO).
  const patientBirthDate = requireIsoDate(
    input.patientBirthDate,
    'La date de naissance',
  );

  if (!Array.isArray(input.uniqueIds) || input.uniqueIds.length === 0) {
    throw new AppError(
      'Sélectionnez au moins un exemplaire stérilisé.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const uniqueIds = input.uniqueIds.map((id) => {
    if (typeof id !== 'string' || !id.trim()) {
      throw new AppError(
        'Identifiant d’exemplaire invalide.',
        400,
        'VALIDATION_ERROR',
      );
    }
    return id.trim();
  });

  const seen = new Set<string>();
  for (const id of uniqueIds) {
    if (seen.has(id)) {
      throw new AppError(
        `L’identifiant « ${id} » est en double dans la sélection.`,
        400,
        'VALIDATION_ERROR',
      );
    }
    seen.add(id);
  }

  return { patientLastName, patientFirstName, patientBirthDate, uniqueIds };
}

/**
 * Crée un dossier : figage des exemplaires, attribution du code DT-, transaction.
 */
export async function createTraceabilityDossier(
  db: SterioDb,
  userId: number,
  input: CreateTraceabilityDossierInput,
): Promise<TraceabilityDossier> {
  const normalized = normalizeCreateInput(input);
  const snapshots = await loadInstancesForDossierFreeze(db, userId, normalized.uniqueIds);

  const foundIds = new Set(snapshots.map((s) => s.uniqueId));
  const missing = normalized.uniqueIds.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw new AppError(
      `Exemplaire(s) introuvable(s) : ${missing.join(', ')}.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  // Tri chronologique par date de cycle, puis n° de cycle, puis unique_id.
  const ordered = [...snapshots].sort((a, b) => {
    if (a.cycleDate !== b.cycleDate) {
      return a.cycleDate.localeCompare(b.cycleDate);
    }
    if (a.cycleNumber !== b.cycleNumber) {
      return a.cycleNumber - b.cycleNumber;
    }
    return a.uniqueId.localeCompare(b.uniqueId);
  });

  const localDate = todayIsoDateLocal();

  const dossierId = await db.transaction(async (tx) => {
    const dossierCode = await allocateDossierCode(tx, userId, localDate);

    const [inserted] = await tx
      .insert(traceabilityDossiers)
      .values({
        userId,
        dossierCode,
        patientLastName: normalized.patientLastName,
        patientFirstName: normalized.patientFirstName,
        patientBirthDate: normalized.patientBirthDate,
      })
      .returning();

    for (let i = 0; i < ordered.length; i++) {
      const snap = ordered[i]!;
      await tx.insert(traceabilityDossierItems)
        .values({
          userId,
          dossierId: inserted!.id,
          sterilizedInstanceId: snap.instanceId,
          uniqueIdFrozen: snap.uniqueId,
          deviceNameFrozen: snap.deviceNameFrozen,
          deviceCategoryFrozen: snap.deviceCategoryFrozen,
          dluDateFrozen: snap.dluDateFrozen,
          cycleDateFrozen: snap.cycleDate,
          cycleNumberFrozen: snap.cycleNumber,
          sterilizerNameFrozen: snap.sterilizerName,
          sterilizerShortCodeFrozen: snap.sterilizerShortCode,
          operatorNameFrozen: snap.operatorName,
          cycleStatusFrozen: snap.cycleStatus,
          sortOrder: i,
        });
    }

    return inserted!.id;
  });

  return await getTraceabilityDossierById(db, userId, dossierId);
}

/**
 * Supprime un dossier et ses items (cascade SQL).
 */
export async function deleteTraceabilityDossier(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<void> {
  const [deleted] = await db
    .delete(traceabilityDossiers)
    .where(and(eq(traceabilityDossiers.userId, userId), eq(traceabilityDossiers.id, id)))
    .returning({ id: traceabilityDossiers.id });

  if (!deleted) {
    throw new AppError('Dossier de traçabilité introuvable.', 404, 'NOT_FOUND');
  }
}
