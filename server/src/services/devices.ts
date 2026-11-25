/**
 * Service métier — catalogue des dispositifs médicaux (PRD §6.2).
 *
 * Gère le CRUD et l'archivage logique : un dispositif référencé par l'historique
 * n'est jamais supprimé physiquement, seulement masqué des sélections futures.
 * Toutes les opérations sont scopées par `userId` (cabinet).
 */

import { and, eq } from 'drizzle-orm';
import type { CreateDeviceInput, Device, UpdateDeviceInput } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { devices } from '../db/schema.js';
import { AppError } from '../errors.js';
import { nowIso } from '../utils/dates.js';
import {
  normalizeOptionalCategory,
  requireNonEmptyName,
  requirePositiveDluDays,
} from '../utils/validation.js';

/** Projette une ligne Postgres vers le contrat API partagé. */
function toDevice(row: typeof devices.$inferSelect): Device {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    dluDays: row.dluDays,
    archived: row.archived,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Liste les dispositifs du cabinet, optionnellement filtrés sur les actifs uniquement.
 */
export async function listDevices(
  db: SterioDb,
  userId: number,
  activeOnly = false,
): Promise<Device[]> {
  const rows = await db
    .select()
    .from(devices)
    .where(eq(devices.userId, userId));
  const filtered = activeOnly ? rows.filter((r) => !r.archived) : rows;
  return filtered
    .map(toDevice)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Retourne un dispositif par identifiant ou lève une 404 (hors scope user → 404). */
export async function getDeviceById(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Device> {
  const row = await db
    .select()
    .from(devices)
    .where(and(eq(devices.userId, userId), eq(devices.id, id)))
    .then((rows) => rows[0]);
  if (!row) {
    throw new AppError('Dispositif introuvable.', 404, 'NOT_FOUND');
  }
  return toDevice(row);
}

/** Crée un nouveau dispositif dans le catalogue du cabinet. */
export async function createDevice(
  db: SterioDb,
  userId: number,
  input: CreateDeviceInput,
): Promise<Device> {
  const name = requireNonEmptyName(input.name, 'Le nom');
  const category = normalizeOptionalCategory(input.category);
  const dluDays = requirePositiveDluDays(input.dluDays);

  const [inserted] = await db
    .insert(devices)
    .values({ userId, name, category, dluDays })
    .returning();

  return toDevice(inserted!);
}

/** Met à jour un dispositif existant (sans toucher aux cycles passés). */
export async function updateDevice(
  db: SterioDb,
  userId: number,
  id: number,
  input: UpdateDeviceInput,
): Promise<Device> {
  const name = requireNonEmptyName(input.name, 'Le nom');
  const category = normalizeOptionalCategory(input.category);
  const dluDays = requirePositiveDluDays(input.dluDays);

  const [updated] = await db
    .update(devices)
    .set({ name, category, dluDays, updatedAt: nowIso() })
    .where(and(eq(devices.userId, userId), eq(devices.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Dispositif introuvable.', 404, 'NOT_FOUND');
  }

  return toDevice(updated);
}

/** Archive un dispositif (masqué des sélections, conservé en historique). */
export async function archiveDevice(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Device> {
  const [updated] = await db
    .update(devices)
    .set({ archived: true, updatedAt: nowIso() })
    .where(and(eq(devices.userId, userId), eq(devices.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Dispositif introuvable.', 404, 'NOT_FOUND');
  }

  return toDevice(updated);
}

/** Réactive un dispositif précédemment archivé. */
export async function unarchiveDevice(
  db: SterioDb,
  userId: number,
  id: number,
): Promise<Device> {
  const [updated] = await db
    .update(devices)
    .set({ archived: false, updatedAt: nowIso() })
    .where(and(eq(devices.userId, userId), eq(devices.id, id)))
    .returning();

  if (!updated) {
    throw new AppError('Dispositif introuvable.', 404, 'NOT_FOUND');
  }

  return toDevice(updated);
}
