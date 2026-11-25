/**
 * Export / import JSON des tables métier PostgreSQL — scopé par user (S3).
 *
 * Utilisé par export.ts et import.ts : dump portable par cabinet sans
 * `pg_dump` ni TRUNCATE global. L'import remappe les IDs et force `user_id`.
 */

import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import type { SterioDb } from './index.js';
import {
  attachments,
  cycleItems,
  cycles,
  devices,
  EXPORT_TABLE_ORDER,
  operators,
  settings,
  sterilizedInstances,
  sterilizers,
  traceabilityDossierItems,
  traceabilityDossiers,
} from './schema.js';

/**
 * SHA-256 d’un buffer vide (`sha256Hex(Buffer.alloc(0))`).
 * Placeholder SQL si un dump pré-T2 n’a pas `content_sha256` — l’import
 * recalcule l’empreinte au `put` du binaire lu.
 */
const EMPTY_BUFFER_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

/** Tables Drizzle indexées par nom SQL (ordre FK respecté à l'import). */
const TABLE_MAP = {
  devices,
  sterilizers,
  operators,
  settings,
  cycles,
  cycle_items: cycleItems,
  sterilized_instances: sterilizedInstances,
  attachments,
  traceability_dossiers: traceabilityDossiers,
  traceability_dossier_items: traceabilityDossierItems,
} as const;

export type DumpTableName = (typeof EXPORT_TABLE_ORDER)[number];

/** Dump JSON : nom de table → lignes sérialisées. */
export type DatabaseDump = Record<DumpTableName, Record<string, unknown>[]>;

/** Ordre de suppression (enfants d'abord) pour vider un user sans toucher aux autres. */
const DELETE_ORDER: DumpTableName[] = [
  ...EXPORT_TABLE_ORDER,
].reverse() as DumpTableName[];

/**
 * Exporte les tables métier d'un seul cabinet.
 * La table `users` n'est jamais incluse.
 */
export async function exportAllTables(
  db: SterioDb,
  userId: number,
): Promise<DatabaseDump> {
  const dump = {} as DatabaseDump;

  for (const tableName of EXPORT_TABLE_ORDER) {
    const table = TABLE_MAP[tableName];
    const rows = await db
      .select()
      .from(table)
      .where(eq(table.userId, userId));
    dump[tableName] = rows as Record<string, unknown>[];
  }

  return dump;
}

/**
 * Retourne les ids de cycles appartenant à un user (filtrage PJ export).
 */
export async function listCycleIdsForUser(
  db: SterioDb,
  userId: number,
): Promise<number[]> {
  const rows = await db
    .select({ id: cycles.id })
    .from(cycles)
    .where(eq(cycles.userId, userId));
  return rows.map((r) => r.id);
}

/**
 * Supprime les lignes métier d'un user sur une connexion déjà ouverte
 * (transaction appelante ou client Drizzle). Pas de `BEGIN` interne.
 */
export async function deleteAllTablesForUserOn(
  db: SterioDb,
  userId: number,
): Promise<void> {
  for (const tableName of DELETE_ORDER) {
    const table = TABLE_MAP[tableName];
    await db.delete(table).where(eq(table.userId, userId));
  }
}

/**
 * Supprime toutes les lignes métier d'un user (ordre FK inverse).
 * Ne touche pas aux autres cabinets ni à la table `users`.
 */
export async function deleteAllTablesForUser(
  db: SterioDb,
  userId: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    await deleteAllTablesForUserOn(tx, userId);
  });
}

/** Convertit snake_case SQL vers camelCase Drizzle pour une ligne importée. */
function snakeToCamel(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** Normalise une ligne dump (snake ou camel) vers les clés camelCase Drizzle. */
function normalizeRowKeys(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const camel = key.includes('_') ? snakeToCamel(key) : key;
    out[camel] = value;
  }
  return out;
}

/** Remappe un champ FK nullable via la table de correspondance d'ids. */
function remapFk(
  value: unknown,
  idMap: Map<number, number>,
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const oldId = Number(value);
  if (!Number.isInteger(oldId)) {
    return null;
  }
  return idMap.get(oldId) ?? null;
}

/** Remappe device_order_ids JSON après changement d'ids dispositifs. */
function remapDeviceOrderIds(
  raw: unknown,
  deviceIdMap: Map<number, number>,
): string {
  let ids: number[] = [];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        ids = parsed
          .map((v) => Number(v))
          .filter((n) => Number.isInteger(n) && n > 0);
      }
    } catch {
      ids = [];
    }
  } else if (Array.isArray(raw)) {
    ids = raw.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  }
  const remapped = ids
    .map((id) => deviceIdMap.get(id))
    .filter((id): id is number => id !== undefined);
  return JSON.stringify(remapped);
}

/**
 * Importe un dump JSON pour un user : supprime ses données, réinsère avec
 * remapping d'ids et force `user_id`. Compatible dumps S1 sans `user_id`.
 *
 * Pièces jointes : `stored_path` = `pending:{uuid}` (non servi). L’appelant
 * (`import.ts`) pose l’objet puis met à jour la clé ADR 012 après `returning id`.
 */
export type ImportIdMaps = Partial<Record<DumpTableName, Map<number, number>>>;

export async function importAllTables(
  db: SterioDb,
  userId: number,
  dump: DatabaseDump,
): Promise<ImportIdMaps> {
  const idMaps: ImportIdMaps = {};

  await db.transaction(async (tx) => {
    for (const tableName of DELETE_ORDER) {
      const table = TABLE_MAP[tableName];
      await tx.delete(table).where(eq(table.userId, userId));
    }

    for (const tableName of EXPORT_TABLE_ORDER) {
      const rawRows = dump[tableName];
      if (!rawRows || rawRows.length === 0) {
        idMaps[tableName] = new Map();
        continue;
      }

      const table = TABLE_MAP[tableName];
      const idMap = new Map<number, number>();
      idMaps[tableName] = idMap;

      for (const rawRow of rawRows) {
        const row = normalizeRowKeys(rawRow);
        const oldId = Number(row.id);
        const insertRow: Record<string, unknown> = { userId };

        for (const [key, value] of Object.entries(row)) {
          if (key === 'id' || key === 'userId') {
            continue;
          }

          if (tableName === 'settings') {
            if (key === 'lastNormalOperatorId' || key === 'lastTestOperatorId') {
              insertRow[key] = remapFk(value, idMaps.operators ?? new Map());
              continue;
            }
            if (key === 'lastNormalSterilizerId' || key === 'lastTestSterilizerId') {
              insertRow[key] = remapFk(value, idMaps.sterilizers ?? new Map());
              continue;
            }
            if (key === 'deviceOrderIds') {
              insertRow[key] = remapDeviceOrderIds(
                value,
                idMaps.devices ?? new Map(),
              );
              continue;
            }
          }

          if (tableName === 'cycles') {
            if (key === 'sterilizerId') {
              insertRow[key] = remapFk(value, idMaps.sterilizers ?? new Map());
              continue;
            }
            if (key === 'operatorId') {
              insertRow[key] = remapFk(value, idMaps.operators ?? new Map());
              continue;
            }
          }

          if (tableName === 'cycle_items') {
            if (key === 'cycleId') {
              insertRow[key] = remapFk(value, idMaps.cycles ?? new Map());
              continue;
            }
            if (key === 'deviceId') {
              insertRow[key] = remapFk(value, idMaps.devices ?? new Map());
              continue;
            }
          }

          if (tableName === 'sterilized_instances' && key === 'cycleItemId') {
            insertRow[key] = remapFk(value, idMaps.cycle_items ?? new Map());
            continue;
          }

          if (tableName === 'attachments') {
            // `stored_path` réel (clé ADR 012) est posé après `returning id` +
            // `put` dans import.ts — jamais l’ancienne clé ni `{newCycleId}/fichier`.
            if (key === 'storedPath') {
              continue;
            }
            if (key === 'cycleId') {
              insertRow[key] = remapFk(value, idMaps.cycles ?? new Map());
              continue;
            }
          }

          if (tableName === 'traceability_dossier_items') {
            if (key === 'dossierId') {
              insertRow[key] = remapFk(
                value,
                idMaps.traceability_dossiers ?? new Map(),
              );
              continue;
            }
            if (key === 'sterilizedInstanceId') {
              insertRow[key] = remapFk(
                value,
                idMaps.sterilized_instances ?? new Map(),
              );
              continue;
            }
          }

          insertRow[key] = value;
        }

        if (tableName === 'attachments') {
          insertRow.storedPath = `pending:${randomUUID()}`;
          const sha =
            typeof insertRow.contentSha256 === 'string'
              ? insertRow.contentSha256.toLowerCase()
              : '';
          insertRow.contentSha256 = SHA256_HEX_RE.test(sha)
            ? sha
            : EMPTY_BUFFER_SHA256;
        }

        const [inserted] = await tx
          .insert(table)
          .values(insertRow as never)
          .returning({ id: table.id });

        if (Number.isInteger(oldId) && oldId > 0 && inserted) {
          idMap.set(oldId, inserted.id);
        }
      }
    }
  });

  return idMaps;
}
