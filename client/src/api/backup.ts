/**
 * Sauvegardes automatiques du poste — `/api/desktop/backup/*`.
 *
 * Le client ne transmet jamais un chemin : choisir ou ouvrir un dossier
 * est une action du pont, et le serveur répond par l’état courant.
 */

import type {
  BackupChooseFolderResult,
  BackupStatus,
  OpenDesktopFolderResult,
  UpdateBackupSettingsInput,
} from '@sterio/shared';

import { requestJson } from './request';

/** État des sauvegardes automatiques. */
export function fetchBackupStatus(): Promise<BackupStatus> {
  return requestJson<BackupStatus>('/api/desktop/backup');
}

/** Enregistre l’activation et le nombre de fichiers conservés. */
export function updateBackupSettings(
  input: UpdateBackupSettingsInput,
): Promise<BackupStatus> {
  return requestJson<BackupStatus>('/api/desktop/backup/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Lance une sauvegarde tout de suite et renvoie l’état qui en résulte. */
export function backupNow(): Promise<BackupStatus> {
  return requestJson<BackupStatus>('/api/desktop/backup/now', { method: 'POST' });
}

/** Demande au poste de choisir le dossier. Dans le navigateur, `message` l’explique. */
export function chooseBackupFolder(): Promise<BackupChooseFolderResult> {
  return requestJson<BackupChooseFolderResult>('/api/desktop/backup/choose-folder', {
    method: 'POST',
  });
}

/** Ouvre le dossier effectif. Aucun chemin n’est envoyé. */
export function openBackupFolder(): Promise<OpenDesktopFolderResult> {
  return requestJson<OpenDesktopFolderResult>('/api/desktop/backup/open-folder', {
    method: 'POST',
  });
}

/** L’utilisateur reporte la proposition de restauration. */
export function dismissRestoreOffer(): Promise<BackupStatus> {
  return requestJson<BackupStatus>('/api/desktop/backup/dismiss-restore-offer', {
    method: 'POST',
  });
}

/** Restaure l’archive automatique la plus récente, choisie par le serveur. */
export function restoreLatestBackup(): Promise<{ ok: true }> {
  return requestJson<{ ok: true }>('/api/desktop/backup/restore-latest', {
    method: 'POST',
  });
}
