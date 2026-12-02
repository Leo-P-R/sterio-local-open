/**
 * Enregistrement de fichiers binaires (PDF, CSV, images…) proposés par l’API.
 *
 * Le navigateur reçoit un blob et ouvre la boîte « Enregistrer sous »,
 * ou écrit dans le dossier forcé par les tests.
 */

import type { ApiErrorBody } from '@sterio/shared';

import { apiFetch } from './request';

/**
 * Le blob doit rester lisible pendant la boîte « Enregistrer sous ».
 * Une révocation dans la foulée du clic vide le fichier : la boîte
 * s’ouvre, l’utilisateur valide, et rien n’est écrit sur le disque.
 */
const BLOB_URL_HOLD_MS = 10 * 60 * 1000;

/**
 * Récupère une ressource binaire et la propose à l’enregistrement.
 */
export async function downloadBlob(
  path: string,
  fallbackFilename: string,
): Promise<void> {
  const response = await apiFetch(path, {
    headers: { Accept: '*/*' },
  });

  if (!response.ok) {
    let message = `Erreur HTTP ${response.status}`;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body?.error?.message) {
        message = body.error.message;
      }
    } catch {
      // Corps non JSON.
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition');
  let filename = fallbackFilename;
  const match = disposition?.match(/filename="([^"]+)"/);
  if (match?.[1]) {
    filename = match[1];
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), BLOB_URL_HOLD_MS);
}
