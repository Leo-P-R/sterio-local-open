/**
 * Service métier — opérateurs de stérilisation (PRD §6.4).
 *
 * CRUD minimal scopé par cabinet : nom unique requis, archivage logique.
 */

import { and, eq } from 'drizzle-orm';
import type {
  CreateOperatorInput,
  Operator,
  UpdateOperatorInput,
} from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { operators } from '../db/schema.js';
import { AppError } from '../errors.js';
import { nowIso } from '../utils/dates.js';
import { requireNonEmptyName } from '../utils/validation.js';

/** Projette une ligne Postgres vers le contrat API partagé. */
function toOperator(row: typeof operators.$inferSelect): Operator {
  return {
    id: row.id,
    name: row.name,
    archived: row.archived,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Liste les opérateurs du cabinet, optionnellement filtrés sur les actifs uniquement.
 */
export async function listOperators(
  db: SterioDb,
  userId: number,
  activeOnly = false,
): Promise<Operator[]> {
  const rows = await db
    .select()
    .from(operators)
    .where(eq(operators.userId, userId));
  const filtered = activeOnly ? rows.filter((r) => !r.archived) : rows;
  return filtered
    .map(toOperator)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Retourne un opérateur par identifiant ou lève une 404. */
export async function getOperatorById(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Operator> {
  const row = await db
    .select()
    .from(operators)
    .where(and(eq(operators.userId, userId), eq(operators.id, id)))
    .then((rows) => rows[0]);
  if (!row) {
    throw new AppError('Opérateur introuvable.', 404, 'NOT_FOUND');
  }
  return toOperator(row);
}

/** Ajoute un nouvel opérateur au cabinet. */
export async function createOperator(
  db: SterioDb,
  userId: number,
  input: CreateOperatorInput,
): Promise<Operator> {
  const name = requireNonEmptyName(input.name, 'Le nom');

  const [inserted] = await db
    .insert(operators)
    .values({ userId, name })
    .returning();

  return toOperator(inserted!);
}

/** Renomme un opérateur existant. */
export async function updateOperator(
  db: SterioDb,
  userId: number,
  id: number,
  input: UpdateOperatorInput,
): Promise<Operator> {
  const name = requireNonEmptyName(input.name, 'Le nom');

  const [updated] = await db
    .update(operators)
    .set({ name, updatedAt: nowIso() })
    .where(and(eq(operators.userId, userId), eq(operators.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Opérateur introuvable.', 404, 'NOT_FOUND');
  }

  return toOperator(updated);
}

/** Archive un opérateur. */
export async function archiveOperator(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Operator> {
  const [updated] = await db
    .update(operators)
    .set({ archived: true, updatedAt: nowIso() })
    .where(and(eq(operators.userId, userId), eq(operators.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Opérateur introuvable.', 404, 'NOT_FOUND');
  }

  return toOperator(updated);
}

/** Réactive un opérateur archivé. */
export async function unarchiveOperator(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Operator> {
  const [updated] = await db
    .update(operators)
    .set({ archived: false, updatedAt: nowIso() })
    .where(and(eq(operators.userId, userId), eq(operators.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Opérateur introuvable.', 404, 'NOT_FOUND');
  }

  return toOperator(updated);
}
