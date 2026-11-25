/**
 * Service — recherche d'exemplaires stérilisés (autocomplete dossiers).
 *
 * Recherche contains sur `unique_id` et `device_name_frozen` (PRD §6.7).
 */

import { and, eq, like, or, sql } from 'drizzle-orm';
import type { SterilizedInstanceSearchHit } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import {
  cycleItems,
  cycles,
  operators,
  sterilizedInstances,
  sterilizers,
} from '../db/schema.js';
import { AppError } from '../errors.js';

/** Longueur minimale de la requête autocomplete. */
export const STERILIZED_INSTANCE_SEARCH_MIN_Q = 2;
/** Limite par défaut / maximale de résultats. */
export const STERILIZED_INSTANCE_SEARCH_DEFAULT_LIMIT = 15;
export const STERILIZED_INSTANCE_SEARCH_MAX_LIMIT = 30;

/**
 * Recherche des exemplaires pour l'autocomplete de sélection.
 * `@param q` — texte libre (trim) ; refuse si trop court.
 * `@param limit` — plafonné à MAX.
 */
export async function searchSterilizedInstances(
  db: SterioDb,
  userId: number,
  q: string,
  limit = STERILIZED_INSTANCE_SEARCH_DEFAULT_LIMIT,
): Promise<SterilizedInstanceSearchHit[]> {
  const trimmed = typeof q === 'string' ? q.trim() : '';
  if (trimmed.length < STERILIZED_INSTANCE_SEARCH_MIN_Q) {
    throw new AppError(
      `Saisissez au moins ${STERILIZED_INSTANCE_SEARCH_MIN_Q} caractères.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  const capped = Math.min(
    Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : STERILIZED_INSTANCE_SEARCH_DEFAULT_LIMIT),
    STERILIZED_INSTANCE_SEARCH_MAX_LIMIT,
  );

  const escaped = trimmed.replace(/[%_\\]/g, '\\$&');
  const pattern = `%${escaped}%`;

  const rows = await db
    .select({
      id: sterilizedInstances.id,
      uniqueId: sterilizedInstances.uniqueId,
      deviceNameFrozen: cycleItems.deviceNameFrozen,
      dluDateFrozen: cycleItems.dluDateFrozen,
      cycleDate: cycles.cycleDate,
      cycleNumber: cycles.cycleNumber,
      sterilizerShortCode: sterilizers.shortCode,
    })
    .from(sterilizedInstances)
    .innerJoin(cycleItems, eq(sterilizedInstances.cycleItemId, cycleItems.id))
    .innerJoin(cycles, eq(cycleItems.cycleId, cycles.id))
    .innerJoin(sterilizers, eq(cycles.sterilizerId, sterilizers.id))
    .where(
      and(
        eq(cycles.userId, userId),
        or(
          like(sterilizedInstances.uniqueId, pattern),
          like(cycleItems.deviceNameFrozen, pattern),
        ),
      ),
    )
    .orderBy(
      sql`${cycles.cycleDate} DESC`,
      sql`${cycles.cycleNumber} DESC`,
      sterilizedInstances.uniqueId,
    )
    .limit(capped);

  return rows.map((row) => ({
    id: row.id,
    uniqueId: row.uniqueId,
    deviceNameFrozen: row.deviceNameFrozen,
    dluDateFrozen: row.dluDateFrozen,
    cycleDate: row.cycleDate,
    cycleNumber: row.cycleNumber,
    sterilizerShortCode: row.sterilizerShortCode,
  }));
}

/**
 * Charge les métadonnées figées d'exemplaires par leurs `unique_id`.
 * Utilisé à la création d'un dossier (validation + snapshot).
 */
export async function loadInstancesForDossierFreeze(
  db: SterioDb,
  userId: number,
  uniqueIds: string[],
): Promise<
  Array<{
    instanceId: number;
    uniqueId: string;
    deviceNameFrozen: string;
    deviceCategoryFrozen: string;
    dluDateFrozen: string;
    cycleDate: string;
    cycleNumber: number;
    sterilizerName: string;
    sterilizerShortCode: string;
    operatorName: string;
    cycleStatus: string;
  }>
> {
  if (uniqueIds.length === 0) {
    return [];
  }

  const rows = await db
    .select({
      instanceId: sterilizedInstances.id,
      uniqueId: sterilizedInstances.uniqueId,
      deviceNameFrozen: cycleItems.deviceNameFrozen,
      deviceCategoryFrozen: cycleItems.deviceCategoryFrozen,
      dluDateFrozen: cycleItems.dluDateFrozen,
      cycleDate: cycles.cycleDate,
      cycleNumber: cycles.cycleNumber,
      sterilizerName: sterilizers.name,
      sterilizerShortCode: sterilizers.shortCode,
      operatorName: operators.name,
      cycleStatus: cycles.status,
    })
    .from(sterilizedInstances)
    .innerJoin(cycleItems, eq(sterilizedInstances.cycleItemId, cycleItems.id))
    .innerJoin(cycles, eq(cycleItems.cycleId, cycles.id))
    .innerJoin(sterilizers, eq(cycles.sterilizerId, sterilizers.id))
    .innerJoin(operators, eq(cycles.operatorId, operators.id))
    .where(
      and(
        eq(cycles.userId, userId),
        sql`${sterilizedInstances.uniqueId} IN (${sql.join(
        uniqueIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
      ),
    );

  return rows.map((row) => ({
    instanceId: row.instanceId,
    uniqueId: row.uniqueId,
    deviceNameFrozen: row.deviceNameFrozen,
    deviceCategoryFrozen: row.deviceCategoryFrozen,
    dluDateFrozen: row.dluDateFrozen,
    cycleDate: row.cycleDate,
    cycleNumber: row.cycleNumber,
    sterilizerName: row.sterilizerName,
    sterilizerShortCode: row.sterilizerShortCode,
    operatorName: row.operatorName,
    cycleStatus: row.cycleStatus,
  }));
}
