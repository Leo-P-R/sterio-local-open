/**
 * Service métier — stérilisateurs du cabinet (PRD §6.3).
 *
 * Attribue automatiquement le `short_code` (S01, S02…) à la création, scopé par user.
 * Le compteur de cycle est saisi à la création et corrigeable ensuite.
 */

import { and, eq } from 'drizzle-orm';
import type {
  CreateSterilizerInput,
  Sterilizer,
  UpdateSterilizerInput,
} from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { sterilizers } from '../db/schema.js';
import { AppError } from '../errors.js';
import { nowIso } from '../utils/dates.js';
import {
  requireNonEmptyName,
  requireNonNegativeCycleNumber,
} from '../utils/validation.js';

/** Projette une ligne Postgres vers le contrat API partagé. */
function toSterilizer(row: typeof sterilizers.$inferSelect): Sterilizer {
  return {
    id: row.id,
    name: row.name,
    shortCode: row.shortCode,
    currentCycleNumber: row.currentCycleNumber,
    archived: row.archived,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Calcule le prochain code court disponible pour ce cabinet (S01, S02…).
 */
async function generateNextShortCode(db: SterioDb, userId: number): Promise<string> {
  const rows = await db
    .select({ shortCode: sterilizers.shortCode })
    .from(sterilizers)
    .where(eq(sterilizers.userId, userId));
  let max = 0;

  for (const row of rows) {
    const match = /^S(\d+)$/.exec(row.shortCode);
    if (match) {
      max = Math.max(max, Number.parseInt(match[1], 10));
    }
  }

  const next = max + 1;
  if (next > 99) {
    throw new AppError(
      'Limite de stérilisateurs atteinte (99 codes S01–S99).',
      400,
      'SHORT_CODE_LIMIT',
    );
  }

  return `S${String(next).padStart(2, '0')}`;
}

/**
 * Liste les stérilisateurs du cabinet, optionnellement filtrés sur les actifs uniquement.
 */
export async function listSterilizers(
  db: SterioDb,
  userId: number,
  activeOnly = false,
): Promise<Sterilizer[]> {
  const rows = await db
    .select()
    .from(sterilizers)
    .where(eq(sterilizers.userId, userId));
  const filtered = activeOnly ? rows.filter((r) => !r.archived) : rows;
  return filtered
    .map(toSterilizer)
    .sort((a, b) => a.shortCode.localeCompare(b.shortCode));
}

/** Retourne un stérilisateur par identifiant ou lève une 404. */
export async function getSterilizerById(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Sterilizer> {
  const row = await db
    .select()
    .from(sterilizers)
    .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, id)))
    .then((rows) => rows[0]);
  if (!row) {
    throw new AppError('Stérilisateur introuvable.', 404, 'NOT_FOUND');
  }
  return toSterilizer(row);
}

/** Crée un stérilisateur avec attribution automatique du short_code. */
export async function createSterilizer(
  db: SterioDb,
  userId: number,
  input: CreateSterilizerInput,
): Promise<Sterilizer> {
  const name = requireNonEmptyName(input.name, 'Le nom');
  const currentCycleNumber = requireNonNegativeCycleNumber(input.currentCycleNumber);
  const shortCode = await generateNextShortCode(db, userId);

  const [inserted] = await db
    .insert(sterilizers)
    .values({ userId, name, shortCode, currentCycleNumber })
    .returning();

  return toSterilizer(inserted!);
}

/** Met à jour un stérilisateur (nom et compteur corrigeable manuellement). */
export async function updateSterilizer(
  db: SterioDb,
  userId: number,
  id: number,
  input: UpdateSterilizerInput,
): Promise<Sterilizer> {
  const name = requireNonEmptyName(input.name, 'Le nom');
  const currentCycleNumber = requireNonNegativeCycleNumber(input.currentCycleNumber);

  const [updated] = await db
    .update(sterilizers)
    .set({ name, currentCycleNumber, updatedAt: nowIso() })
    .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Stérilisateur introuvable.', 404, 'NOT_FOUND');
  }

  return toSterilizer(updated);
}

/** Archive un stérilisateur. */
export async function archiveSterilizer(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Sterilizer> {
  const [updated] = await db
    .update(sterilizers)
    .set({ archived: true, updatedAt: nowIso() })
    .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Stérilisateur introuvable.', 404, 'NOT_FOUND');
  }

  return toSterilizer(updated);
}

/** Réactive un stérilisateur archivé. */
export async function unarchiveSterilizer(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Sterilizer> {
  const [updated] = await db
    .update(sterilizers)
    .set({ archived: false, updatedAt: nowIso() })
    .where(and(eq(sterilizers.userId, userId), eq(sterilizers.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Stérilisateur introuvable.', 404, 'NOT_FOUND');
  }

  return toSterilizer(updated);
}
