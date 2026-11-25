/**
 * Routes du poste — version, dossiers, ouverture du gestionnaire de fichiers,
 * contrôle de mise à jour. Aucun accès direct au système : tout passe par
 * `/api/desktop/*`. Le navigateur ne contacte pas GitHub.
 */

import type {
  DesktopAbout,
  DesktopFolderTarget,
  DesktopUpdateStatus,
  OpenDesktopFolderResult,
} from '@sterio/shared';

import { requestJson } from './request';

/** Lit les informations affichées dans Paramètres → À propos. */
export function fetchDesktopAbout(): Promise<DesktopAbout> {
  return requestJson<DesktopAbout>('/api/desktop/about');
}

/**
 * Demande au poste d’ouvrir le dossier des données ou celui des journaux.
 * En mode navigateur, la réponse `ok: false` explique la limite.
 */
export function openDesktopFolder(
  target: DesktopFolderTarget,
): Promise<OpenDesktopFolderResult> {
  return requestJson<OpenDesktopFolderResult>('/api/desktop/open', {
    method: 'POST',
    body: JSON.stringify({ target }),
  });
}

/** Dernier résultat du contrôle de version. Ne force pas une nouvelle lecture. */
export function fetchDesktopUpdate(): Promise<DesktopUpdateStatus> {
  return requestJson<DesktopUpdateStatus>('/api/desktop/update');
}

/**
 * Relance le contrôle tout de suite, sans attendre les 24 heures.
 * L’échec réseau arrive comme un état `unavailable`, pas comme une erreur HTTP.
 */
export function checkDesktopUpdate(): Promise<DesktopUpdateStatus> {
  return requestJson<DesktopUpdateStatus>('/api/desktop/update/check', {
    method: 'POST',
  });
}
