/**
 * Route REST — import / restauration ZIP (plan §1.5, PRD §6.6).
 *
 * `POST /api/import` recharge le dump Postgres (`data.json`) et remplace
 * `attachments/` par le contenu d’une archive exportée via `GET /api/export`.
 * Les archives v1 (`sterio.db`) sont refusées (ADR 001, greenfield).
 *
 * Contrat multipart :
 * - un seul fichier ZIP attendu ;
 * - champ recommandé : `archive` (nom de contrat pour le client I4) ;
 * - si le nom de champ diffère, le premier fichier de la requête est accepté.
 *
 * L’archive est streamée sur disque (pas de `toBuffer()` sur le ZIP) avant restauration.
 */

import { createWriteStream } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { pipeline } from 'node:stream/promises';

import type { FastifyInstance } from 'fastify';
import type { MultipartFile } from '@fastify/multipart';
import type { ImportArchiveResponse } from '@sterio/shared';

import type { DesktopBridge } from '../desktop/bridge.js';
import { AppError } from '../errors.js';
import { restoreFromArchive } from '../services/import.js';
import {
  runPostRestoreBackup,
  runPreImportBackupOrRefuse,
  type BackupRunContext,
} from '../services/backup.js';
import { assertNotHistoryExporting } from '../services/history-export-jobs.js';
import {
  acquireRestoreLock,
  releaseRestoreLock,
} from '../services/restore-lock.js';
import { requireUserId } from '../user-context.js';

/** Nom de champ multipart recommandé pour l’archive ZIP (contrat client I4). */
const ARCHIVE_FIELD_NAME = 'archive';

/**
 * Indique si le fichier multipart cible a déjà été choisi (champ `archive` ou premier fichier).
 */
type ChosenArchiveSource = 'archive' | 'fallback';

/**
 * Supprime le fichier ZIP temporaire d’upload (meilleur effort).
 */
function cleanupTempZipBestEffort(zipPath: string | null): void {
  if (!zipPath) {
    return;
  }
  try {
    fs.rmSync(zipPath, { force: true });
  } catch {
    // Nettoyage best-effort : ne masque pas l’erreur métier d’origine.
  }
}

/**
 * Crée un chemin temporaire pour l’upload streaming de l’archive ZIP.
 */
function createTempUploadZipPath(): string {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return path.join(os.tmpdir(), `sterio-import-upload-${suffix}.zip`);
}

/**
 * Vide un flux fichier multipart sans le bufferiser en mémoire.
 */
async function drainMultipartFile(part: MultipartFile): Promise<void> {
  part.file.resume();
  await finished(part.file);
}

/**
 * Stream le contenu d’une partie fichier multipart vers un chemin sur disque.
 */
async function streamMultipartFileToPath(
  part: MultipartFile,
  destinationPath: string,
): Promise<void> {
  await pipeline(part.file, createWriteStream(destinationPath));
}

/**
 * Enregistre la route de restauration depuis une archive ZIP.
 */
export async function importRoutes(
  app: FastifyInstance,
  bridge: DesktopBridge,
): Promise<void> {
  app.post('/api/import', async (request): Promise<ImportArchiveResponse> => {
    const userId = requireUserId(request);
    // Évite de couper une génération d’archive documentaire en cours.
    assertNotHistoryExporting(userId);
    acquireRestoreLock(userId);

    let tempZipPath: string | null = null;
    let chosenSource: ChosenArchiveSource | null = null;

    try {
      const parts = request.parts();

      for await (const part of parts) {
        if (part.type !== 'file') {
          continue;
        }

        const isArchiveField = part.fieldname === ARCHIVE_FIELD_NAME;

        if (isArchiveField) {
          // Le champ `archive` prime : on remplace un fallback déjà streamé si besoin.
          if (tempZipPath && chosenSource === 'fallback') {
            cleanupTempZipBestEffort(tempZipPath);
            tempZipPath = null;
          }

          tempZipPath = createTempUploadZipPath();
          await streamMultipartFileToPath(part, tempZipPath);
          chosenSource = 'archive';
          continue;
        }

        if (chosenSource === 'archive') {
          await drainMultipartFile(part);
          continue;
        }

        if (chosenSource === null) {
          tempZipPath = createTempUploadZipPath();
          await streamMultipartFileToPath(part, tempZipPath);
          chosenSource = 'fallback';
          continue;
        }

        await drainMultipartFile(part);
      }

      if (!tempZipPath) {
        throw new AppError(
          'Aucune archive ZIP fournie. Envoyez le fichier dans le champ multipart « archive ».',
          400,
          'VALIDATION_ERROR',
        );
      }

      const backupContext: BackupRunContext = {
        dataDir: bridge.getDataDir(),
        defaultDirectory: bridge.getDefaultBackupDirectory(),
        userId,
      };
      await restoreFromArchive(tempZipPath, userId, {
        beforeApply: () => runPreImportBackupOrRefuse(backupContext),
      });

      try {
        await runPostRestoreBackup(backupContext);
      } catch (error) {
        // L’import a abouti. Une archive d’après coup manquante ne l’annule pas.
        console.error('[sterio] Sauvegarde après import :', error);
      }

      return { ok: true };
    } finally {
      releaseRestoreLock(userId);
      cleanupTempZipBestEffort(tempZipPath);
    }
  });
}
