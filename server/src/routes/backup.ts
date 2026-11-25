/**
 * Routes des sauvegardes automatiques — `/api/desktop/backup/*` (R2).
 *
 * Le pont est un argument, pas une option de plugin. Aucun chemin n’est
 * accepté depuis le client : le dossier vient de `config.json` ou du pont,
 * et la restauration choisit elle-même l’archive la plus récente.
 *
 * Ces routes restent sous `/api/desktop`, donc le verrou de restauration
 * ne les bloque pas. Le service, lui, refuse une sauvegarde pendant une
 * restauration, sauf le filet préalable à l’import.
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { BackupChooseFolderResult, BackupStatus } from '@sterio/shared';

import type { DesktopBridge } from '../desktop/bridge.js';
import { AppError } from '../errors.js';
import {
  BackupFailure,
  classifyBackupError,
  dismissRestoreOffer,
  getBackupStatus,
  readBackupSettings,
  restoreLatestBackup,
  runManualBackup,
  saveBackupDirectory,
  updateBackupSettings,
  type BackupRunContext,
} from '../services/backup.js';
import { requireUserId } from '../user-context.js';

function workstation(bridge: DesktopBridge): { dataDir: string; defaultDirectory: string } {
  const dataDir = bridge.getDataDir().trim();
  if (dataDir === '') {
    throw new AppError(
      'Le dossier de données du poste n’est pas configuré. Les sauvegardes ne peuvent pas être enregistrées.',
      503,
      'BACKUP_UNAVAILABLE',
    );
  }
  const defaultDirectory = bridge.getDefaultBackupDirectory().trim();
  if (defaultDirectory === '') {
    throw new AppError(
      'Le dossier de sauvegarde par défaut n’est pas configuré.',
      503,
      'BACKUP_UNAVAILABLE',
    );
  }
  return { dataDir, defaultDirectory };
}

function context(request: FastifyRequest, bridge: DesktopBridge): BackupRunContext {
  const paths = workstation(bridge);
  return {
    dataDir: paths.dataDir,
    defaultDirectory: paths.defaultDirectory,
    userId: requireUserId(request),
  };
}

function readSettingsBody(body: unknown): { enabled?: boolean; retainCount?: number } {
  if (body === undefined || body === null) {
    return {};
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError('Les réglages de sauvegarde sont illisibles.', 400, 'VALIDATION_ERROR');
  }
  const record = body as Record<string, unknown>;
  const result: { enabled?: boolean; retainCount?: number } = {};
  if ('enabled' in record && record.enabled !== undefined) {
    if (typeof record.enabled !== 'boolean') {
      throw new AppError(
        'L’activation des sauvegardes doit être indiquée par vrai ou faux.',
        400,
        'VALIDATION_ERROR',
      );
    }
    result.enabled = record.enabled;
  }
  if ('retainCount' in record && record.retainCount !== undefined) {
    const value = record.retainCount;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 3 || value > 60) {
      throw new AppError(
        'Le nombre de sauvegardes conservées doit être un entier entre 3 et 60.',
        400,
        'VALIDATION_ERROR',
      );
    }
    result.retainCount = value;
  }
  return result;
}

/**
 * Enregistre les routes de sauvegarde à côté de celles du poste.
 */
export async function backupRoutes(app: FastifyInstance, bridge: DesktopBridge): Promise<void> {
  app.get('/api/desktop/backup', async (request): Promise<BackupStatus> => {
    return getBackupStatus(context(request, bridge));
  });

  app.put('/api/desktop/backup/settings', async (request): Promise<BackupStatus> => {
    const ctx = context(request, bridge);
    const input = readSettingsBody(request.body);
    updateBackupSettings(ctx.dataDir, input);
    return getBackupStatus(ctx);
  });

  app.post('/api/desktop/backup/now', async (request): Promise<BackupStatus> => {
    const ctx = context(request, bridge);
    try {
      await runManualBackup(ctx);
    } catch (error) {
      if (!(error instanceof BackupFailure)) {
        throw error;
      }
    }
    return getBackupStatus(ctx);
  });

  app.post(
    '/api/desktop/backup/choose-folder',
    async (request): Promise<BackupChooseFolderResult> => {
      const ctx = context(request, bridge);
      const picked = await bridge.pickBackupDirectory();
      if (picked.ok && picked.directory && picked.directory.trim() !== '') {
        saveBackupDirectory(ctx.dataDir, picked.directory.trim());
      }
      const status = await getBackupStatus(ctx);
      return {
        ...status,
        ok: picked.ok,
        cancelled: picked.cancelled === true,
        ...(picked.message ? { message: picked.message } : {}),
      };
    },
  );

  app.post('/api/desktop/backup/open-folder', async (request) => {
    const ctx = context(request, bridge);
    const settings = readBackupSettings(ctx.dataDir);
    const directory = settings.directory ?? ctx.defaultDirectory;
    try {
      return await bridge.openDirectory(directory);
    } catch (error) {
      return { ok: false, message: classifyBackupError(error).message };
    }
  });

  app.post('/api/desktop/backup/dismiss-restore-offer', async (request): Promise<BackupStatus> => {
    const ctx = context(request, bridge);
    dismissRestoreOffer(ctx.dataDir);
    return getBackupStatus(ctx);
  });

  app.post('/api/desktop/backup/restore-latest', async (request) => {
    await restoreLatestBackup(context(request, bridge));
    return { ok: true as const };
  });
}
