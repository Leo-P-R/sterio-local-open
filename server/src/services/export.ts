/**
 * Export / sauvegarde complète des données Stério SaaS (PRD §6.6, §11).
 *
 * Produit une archive ZIP horodatée contenant :
 * - `manifest.json` : métadonnées du format (`engine: postgres`, `format: sterio-saas-v1`) ;
 * - `data.json` : dump JSON de toutes les tables métier (`storedPath` = clé objet,
 *   `contentSha256`) ;
 * - `attachments/<cycleId>/<basename>` : binaires lus via `getStorage()` (ADR 012).
 *
 * Le layout ZIP reste celui de la v1 (`cycleId` du dump, pas la clé S3).
 * Working copy = `os.tmpdir()`. Pas de fichier `sterio.db`.
 */

import { createWriteStream } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ZipArchive } from 'archiver';

import { exportAllTables } from '../db/dump.js';
import { getDb } from '../db/index.js';
import type { SterioDb } from '../db/index.js';
import { AppError } from '../errors.js';
import { getStorage, StorageNotFoundError } from '../storage/index.js';

/** Manifeste d'une archive de sauvegarde SaaS. */
export const SAAS_EXPORT_MANIFEST = {
  engine: 'postgres',
  format: 'sterio-saas-v1',
} as const;

/** Résultat d'un export : chemin temporaire du ZIP et nom de fichier proposé. */
export interface ExportArchiveResult {
  archivePath: string;
  filename: string;
  tempDir: string;
}

/** Options injectables (tests unitaires). */
export interface BuildExportOptions {
  /** Instance Drizzle à exporter (défaut : instance production). */
  db?: SterioDb;
}

/**
 * Horodatage local `AAAAMMJJ-HHMMSS`.
 * L’export manuel et la sauvegarde automatique partagent cette horloge,
 * pour que deux archives prises la même seconde ne se confondent pas.
 */
export function formatExportTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const h = pad(date.getHours());
  const min = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  return `${y}${m}${d}-${h}${min}${s}`;
}

export function cleanupExportTempDir(tempDir: string): void {
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Nettoyage best-effort.
  }
}

/** Dernier segment posix d’une clé objet (safeFilename), jamais `original_filename`. */
function storedPathBasename(storedPath: string): string {
  const parts = storedPath.replace(/\\/g, '/').split('/').filter((p) => p.length > 0);
  return parts[parts.length - 1] ?? '';
}

/**
 * Lit les PJ du dump via l’adapter. Un objet manquant ou `pending:` est omis
 * pour ne pas casser l’export du cabinet (le ZIP peut alors ne pas contenir
 * ce fichier ; l’import exigera le binaire s’il est listé dans data.json).
 */
async function collectAttachmentZipEntries(
  dumpAttachments: Record<string, unknown>[],
): Promise<{ zipName: string; body: Buffer }[]> {
  const storage = getStorage();
  const entries: { zipName: string; body: Buffer }[] = [];

  for (const raw of dumpAttachments) {
    const cycleId = Number(raw.cycleId ?? raw.cycle_id);
    const storedPath = String(raw.storedPath ?? raw.stored_path ?? '');
    if (!Number.isInteger(cycleId) || cycleId <= 0) {
      continue;
    }
    if (!storedPath || storedPath.startsWith('pending:')) {
      continue;
    }
    const basename = storedPathBasename(storedPath);
    if (!basename) {
      continue;
    }

    try {
      const body = await storage.getBuffer(storedPath);
      entries.push({
        zipName: `attachments/${cycleId}/${basename}`,
        body,
      });
    } catch (error) {
      if (error instanceof StorageNotFoundError) {
        continue;
      }
      throw error;
    }
  }

  return entries;
}

/**
 * Construit l'archive ZIP de sauvegarde (dump Postgres JSON + pièces jointes).
 */
export async function buildExportArchive(
  userId: number,
  options: BuildExportOptions = {},
): Promise<ExportArchiveResult> {
  const timestamp = formatExportTimestamp();
  const filename = `sterio-export-${timestamp}.zip`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-export-'));
  const archivePath = path.join(tempDir, filename);
  const db = options.db ?? getDb();

  try {
    const dump = await exportAllTables(db, userId);
    const manifestJson = JSON.stringify(SAAS_EXPORT_MANIFEST, null, 2);
    const dataJson = JSON.stringify(dump, null, 2);
    const attachmentEntries = await collectAttachmentZipEntries(dump.attachments ?? []);

    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(archivePath);
      const archive = new ZipArchive({ zlib: { level: 9 } });

      output.on('close', () => resolve());
      output.on('error', reject);
      archive.on('error', reject);
      archive.on('warning', (err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') {
          reject(err);
        }
      });

      archive.pipe(output);

      archive.append(manifestJson, { name: 'manifest.json' });
      archive.append(dataJson, { name: 'data.json' });

      if (attachmentEntries.length === 0) {
        archive.append('', { name: 'attachments/.keep' });
      } else {
        for (const entry of attachmentEntries) {
          archive.append(entry.body, { name: entry.zipName });
        }
      }

      void archive.finalize();
    });

    return { archivePath, filename, tempDir };
  } catch (error) {
    cleanupExportTempDir(tempDir);
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      'Impossible de générer l\u2019archive de sauvegarde.',
      500,
      'INTERNAL_ERROR',
    );
  }
}
