/**
 * Import / restauration complète depuis une archive ZIP SaaS (PRD §6.6, §11).
 *
 * Format SaaS : `manifest.json` + `data.json` (dump Postgres) + `attachments/`.
 * Les archives v1 SQLite (`sterio.db`) sont refusées — greenfield Postgres (ADR 001).
 *
 * Ordre T2 (évite un préfixe user « vide » ou un put hors cabinet) :
 * 1. SQL `importAllTables` (`stored_path` = `pending:{uuid}`, nouveaux ids) ;
 * 2. `put` sous `users/{userRestauré}/…` puis `UPDATE` de la clé ADR 012 ;
 * 3. `deleteObject` des anciennes clés **de ce user** uniquement.
 *
 * Working copy ZIP = `os.tmpdir()`. Le verrou `restore-lock` est géré par la route HTTP.
 */

import { createWriteStream } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { and, eq } from 'drizzle-orm';
import * as yauzl from 'yauzl';

import {
  type DatabaseDump,
  type ImportIdMaps,
  importAllTables,
  exportAllTables,
} from '../db/dump.js';
import { closeDatabase, getDb, initDatabase } from '../db/index.js';
import { attachments } from '../db/schema.js';
import type { SterioDb } from '../db/index.js';
import { SAAS_EXPORT_MANIFEST } from './export.js';
import { AppError, invalidArchiveError, restoreFailedError } from '../errors.js';
import {
  buildAttachmentObjectKey,
  getStorage,
  sha256Hex,
  StorageNotFoundError,
} from '../storage/index.js';

/** Options injectables pour les tests et la restauration hors production. */
export interface RestoreFromArchiveOptions {
  closeDb?: () => Promise<void>;
  initDb?: () => Promise<void>;
  /** Instance Drizzle pour la restauration (tests). */
  db?: SterioDb;
  /**
   * Appelé après la validation de l’archive, avant le filet interne et
   * avant toute écriture en base. S’il échoue, rien n’est appliqué (R11).
   * La route d’import y place la sauvegarde ZIP préalable.
   */
  beforeApply?: () => Promise<void> | void;
}

function cleanupTempDirBestEffort(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Nettoyage best-effort.
  }
}

function isPathInsideExtractRoot(extractDir: string, relativePath: string): boolean {
  const resolvedRoot = path.resolve(extractDir);
  const resolvedTarget = path.resolve(extractDir, relativePath);
  return (
    resolvedTarget === resolvedRoot ||
    resolvedTarget.startsWith(resolvedRoot + path.sep)
  );
}

async function extractZipToDirectory(zipPath: string, extractDir: string): Promise<void> {
  fs.mkdirSync(extractDir, { recursive: true });

  const zipfile = await yauzl.openPromise(zipPath, { lazyEntries: true });

  try {
    for await (const entry of zipfile.eachEntry()) {
      const fileName = entry.fileName;

      const validationMessage = yauzl.validateFileName(fileName);
      if (validationMessage !== null) {
        throw invalidArchiveError(
          'Archive ZIP invalide : chemin de fichier suspect détecté dans l\u2019archive.',
        );
      }

      if (!isPathInsideExtractRoot(extractDir, fileName)) {
        throw invalidArchiveError(
          'Archive ZIP invalide : chemin de fichier hors de l\u2019archive.',
        );
      }

      const destinationPath = path.join(extractDir, fileName);

      if (fileName.endsWith('/')) {
        fs.mkdirSync(destinationPath, { recursive: true });
        continue;
      }

      fs.mkdirSync(path.dirname(destinationPath), { recursive: true });

      const readStream = await zipfile.openReadStreamPromise(entry);
      const writeStream = createWriteStream(destinationPath);
      await pipeline(readStream, writeStream);
    }
  } finally {
    zipfile.close();
  }
}

/**
 * Valide la structure d'une archive SaaS Postgres.
 * Refuse explicitement les archives v1 SQLite contenant `sterio.db`.
 */
function validateExtractedArchive(extractDir: string): DatabaseDump {
  const sqliteDbPath = path.join(extractDir, 'sterio.db');
  if (fs.existsSync(sqliteDbPath)) {
    throw invalidArchiveError(
      'Cette archive provient de Stério v1 (SQLite) et ne peut pas être importée. ' +
        'Seules les archives au format sterio-saas-v1 (manifest.json et data.json) sont acceptées.',
    );
  }

  const manifestPath = path.join(extractDir, 'manifest.json');
  const dataPath = path.join(extractDir, 'data.json');

  if (!fs.existsSync(manifestPath) || !fs.existsSync(dataPath)) {
    throw invalidArchiveError(
      'Archive ZIP invalide : manifest.json et data.json sont requis à la racine de l\u2019archive.',
    );
  }

  let manifest: { engine?: string; format?: string };
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      engine?: string;
      format?: string;
    };
  } catch {
    throw invalidArchiveError('Archive corrompue : manifest.json illisible.');
  }

  if (
    manifest.engine !== SAAS_EXPORT_MANIFEST.engine ||
    manifest.format !== SAAS_EXPORT_MANIFEST.format
  ) {
    throw invalidArchiveError(
      'Archive incompatible : le manifeste ne correspond pas au format sterio-saas-v1 (PostgreSQL).',
    );
  }

  let dump: DatabaseDump;
  try {
    dump = JSON.parse(fs.readFileSync(dataPath, 'utf8')) as DatabaseDump;
  } catch {
    throw invalidArchiveError('Archive corrompue : data.json illisible.');
  }

  const extractedAttachmentsDir = path.join(extractDir, 'attachments');
  if (!fs.existsSync(extractedAttachmentsDir)) {
    fs.mkdirSync(extractedAttachmentsDir, { recursive: true });
  }

  return dump;
}

/** Dernier segment d’une clé objet (safeFilename), pas `original_filename`. */
function storedPathBasename(storedPath: string): string {
  const parts = storedPath.replace(/\\/g, '/').split('/').filter((p) => p.length > 0);
  return parts[parts.length - 1] ?? '';
}

/**
 * Re-valide le basename avant `buildAttachmentObjectKey` (pas de `/`, `..`).
 * Un dump forgé avec un nom dangereux est refusé.
 */
function isSafeZipBasename(name: string): boolean {
  if (typeof name !== 'string' || name.trim() === '') {
    return false;
  }
  if (
    name.includes('/') ||
    name.includes('\\') ||
    name.includes('\0') ||
    name.includes('..')
  ) {
    return false;
  }
  return path.basename(name) === name;
}

function readDumpAttachment(raw: Record<string, unknown>): {
  id: number;
  cycleId: number;
  storedPath: string;
  mimeType: string;
} {
  return {
    id: Number(raw.id),
    cycleId: Number(raw.cycleId ?? raw.cycle_id),
    storedPath: String(raw.storedPath ?? raw.stored_path ?? ''),
    mimeType: String(raw.mimeType ?? raw.mime_type ?? 'application/octet-stream'),
  };
}

/** Clés objet actuelles du cabinet (hors `pending:`) — à retirer après un import réussi. */
async function listUserObjectKeys(db: SterioDb, userId: number): Promise<string[]> {
  const rows = await db
    .select({ storedPath: attachments.storedPath })
    .from(attachments)
    .where(eq(attachments.userId, userId));
  return rows
    .map((row) => row.storedPath)
    .filter((key) => key.length > 0 && !key.startsWith('pending:'));
}

/**
 * Filet disque : même layout ZIP `attachments/<cycleId>/<basename>`,
 * alimenté par `getBuffer` (plus de copie d’un dossier cycle).
 */
async function writeAttachmentFilesFromStorage(
  dump: DatabaseDump,
  destDir: string,
): Promise<void> {
  fs.mkdirSync(destDir, { recursive: true });
  const storage = getStorage();

  for (const raw of dump.attachments ?? []) {
    const row = readDumpAttachment(raw);
    if (!Number.isInteger(row.cycleId) || row.cycleId <= 0) {
      continue;
    }
    if (!row.storedPath || row.storedPath.startsWith('pending:')) {
      continue;
    }
    const basename = storedPathBasename(row.storedPath);
    if (!isSafeZipBasename(basename)) {
      continue;
    }
    try {
      const body = await storage.getBuffer(row.storedPath);
      const cycleDir = path.join(destDir, String(row.cycleId));
      fs.mkdirSync(cycleDir, { recursive: true });
      fs.writeFileSync(path.join(cycleDir, basename), body);
    } catch (error) {
      if (error instanceof StorageNotFoundError) {
        continue;
      }
      throw error;
    }
  }
}

async function backupCurrentStateToSafetyNet(
  safetyDir: string,
  db: SterioDb,
  userId: number,
): Promise<void> {
  fs.mkdirSync(safetyDir, { recursive: true });

  const dump = await exportAllTables(db, userId);
  fs.writeFileSync(
    path.join(safetyDir, 'data.json'),
    JSON.stringify(dump, null, 2),
  );
  fs.writeFileSync(
    path.join(safetyDir, 'manifest.json'),
    JSON.stringify(SAAS_EXPORT_MANIFEST, null, 2),
  );

  await writeAttachmentFilesFromStorage(dump, path.join(safetyDir, 'attachments'));
}

/**
 * Pose les binaires extraits sous le préfixe du **user restauré**, puis
 * met à jour `stored_path` (et `content_sha256` du binaire lu).
 *
 * `strict` : ZIP importé → fichier manquant / basename invalide = erreur.
 * Filet de sécurité → best-effort (on tente le reste, on ne jure pas le succès).
 */
async function uploadDumpAttachments(params: {
  db: SterioDb;
  userId: number;
  dump: DatabaseDump;
  idMaps: ImportIdMaps;
  filesRoot: string;
  strict: boolean;
}): Promise<Set<string>> {
  const newKeys = new Set<string>();
  const storage = getStorage();

  for (const raw of params.dump.attachments ?? []) {
    const row = readDumpAttachment(raw);
    const newCycleId = params.idMaps.cycles?.get(row.cycleId);
    const newId = params.idMaps.attachments?.get(row.id);

    // ZIP forgé / cycle d’un autre cabinet : ne jamais put hors de ce user.
    if (newCycleId === undefined || newId === undefined) {
      continue;
    }

    const basename = storedPathBasename(row.storedPath);
    if (!isSafeZipBasename(basename)) {
      if (params.strict) {
        throw invalidArchiveError(
          'Archive invalide : nom de fichier de pièce jointe non autorisé.',
        );
      }
      continue;
    }

    const relativeZipPath = path.join(
      'attachments',
      String(row.cycleId),
      basename,
    );
    if (!isPathInsideExtractRoot(params.filesRoot, relativeZipPath)) {
      if (params.strict) {
        throw invalidArchiveError(
          'Archive ZIP invalide : chemin de fichier hors de l\u2019archive.',
        );
      }
      continue;
    }

    const sourcePath = path.join(params.filesRoot, relativeZipPath);
    if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      if (params.strict) {
        throw restoreFailedError(
          'La restauration a échoué : fichier de pièce jointe manquant dans l\u2019archive.',
        );
      }
      continue;
    }

    const body = fs.readFileSync(sourcePath);
    const key = buildAttachmentObjectKey({
      userId: params.userId,
      cycleId: newCycleId,
      attachmentId: newId,
      safeFilename: basename,
    });

    try {
      await storage.put({
        key,
        body,
        contentType: row.mimeType,
      });
    } catch {
      if (params.strict) {
        throw restoreFailedError(
          'La restauration a échoué : impossible d\u2019enregistrer une pièce jointe.',
        );
      }
      continue;
    }

    await params.db
      .update(attachments)
      .set({ storedPath: key, contentSha256: sha256Hex(body) })
      .where(
        and(eq(attachments.userId, params.userId), eq(attachments.id, newId)),
      );
    newKeys.add(key);
  }

  return newKeys;
}

async function applyExtractedStateToTargets(
  extractDir: string,
  db: SterioDb,
  userId: number,
  dump: DatabaseDump,
): Promise<void> {
  const oldKeys = await listUserObjectKeys(db, userId);
  const idMaps = await importAllTables(db, userId, dump);
  const newKeys = await uploadDumpAttachments({
    db,
    userId,
    dump,
    idMaps,
    filesRoot: extractDir,
    strict: true,
  });

  const storage = getStorage();
  for (const oldKey of oldKeys) {
    if (newKeys.has(oldKey)) {
      continue;
    }
    try {
      await storage.deleteObject(oldKey);
    } catch {
      // Orphelin acceptable : le SQL pointe déjà vers les nouvelles clés.
    }
  }
}

async function restoreStateFromSafetyNet(
  safetyDir: string,
  db: SterioDb,
  userId: number,
): Promise<void> {
  const dump = JSON.parse(
    fs.readFileSync(path.join(safetyDir, 'data.json'), 'utf8'),
  ) as DatabaseDump;
  const idMaps = await importAllTables(db, userId, dump);
  await uploadDumpAttachments({
    db,
    userId,
    dump,
    idMaps,
    filesRoot: safetyDir,
    strict: false,
  });
}

/**
 * Restaure une sauvegarde ZIP SaaS : rechargement Postgres + remplacement des PJ.
 */
export async function restoreFromArchive(
  zipPath: string,
  userId: number,
  options?: RestoreFromArchiveOptions,
): Promise<void> {
  const closeDb = options?.closeDb ?? closeDatabase;
  const initDb = options?.initDb ?? initDatabase;

  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-import-'));
  let safetyDir: string | null = null;

  try {
    try {
      await extractZipToDirectory(zipPath, extractDir);
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw invalidArchiveError(
        'Archive ZIP invalide ou corrompue : impossible d\u2019extraire le contenu.',
      );
    }

    const dump = validateExtractedArchive(extractDir);

    // Le filet ZIP (R11) doit échouer avant le moindre remplacement.
    if (options?.beforeApply) {
      await options.beforeApply();
    }

    safetyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-restore-safety-'));

    const db = options?.db ?? getDb();
    await backupCurrentStateToSafetyNet(safetyDir, db, userId);

    try {
      await applyExtractedStateToTargets(extractDir, db, userId, dump);
    } catch (swapError) {
      try {
        await restoreStateFromSafetyNet(safetyDir, db, userId);
        if (options?.initDb) {
          await initDb();
        }
      } catch {
        // Rollback best-effort : on a tenté de rétablir SQL + binaires.
      }

      if (swapError instanceof AppError) {
        throw swapError;
      }
      throw restoreFailedError(
        'La restauration a échoué : impossible de recharger les données PostgreSQL.',
      );
    }

    cleanupTempDirBestEffort(safetyDir);
    safetyDir = null;
    cleanupTempDirBestEffort(extractDir);
  } catch (error) {
    if (safetyDir) {
      cleanupTempDirBestEffort(safetyDir);
    }
    cleanupTempDirBestEffort(extractDir);
    throw error;
  } finally {
    // En prod, closeDb/initDb ne sont pas utilisés — la connexion reste ouverte.
    void closeDb;
    void initDb;
  }
}
