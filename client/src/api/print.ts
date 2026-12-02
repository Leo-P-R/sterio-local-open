/**
 * Demande au poste d’ouvrir un PDF pour l’impression.
 *
 * L’application de bureau écrit le fichier et l’ouvre dans le lecteur.
 * Sans ce pont, la réponse `opened: false` laisse l’appelant proposer
 * l’enregistrement déjà en place : l’interface reste utilisable dans
 * un navigateur. Aucun accès direct au système, seulement HTTP.
 */

import type { ApiErrorBody } from '@sterio/shared';

import { apiFetch } from './request';

/** Document que le poste peut préparer pour l’impression. */
export type PrintDocument = 'labels' | 'report' | 'dossier';

/**
 * `opened` : le lecteur s’en charge, l’appelant n’a plus rien à faire.
 * `save` : le pont est neutre, l’appelant lance l’enregistrement classique.
 */
export type PrintOutcome = 'opened' | 'save';

const PRINT_FAILURE = 'Impression impossible.';

/**
 * Ouvre le PDF pour l’impression, ou signale qu’il faut l’enregistrer.
 *
 * Le message d’erreur du serveur est conservé. S’il manque, ou si la
 * réponse n’est pas exploitable, le repli est « Impression impossible. ».
 */
export async function openForPrint(
  document: PrintDocument,
  id: number,
): Promise<PrintOutcome> {
  let response: Response;
  try {
    response = await apiFetch('/api/desktop/print', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document, id }),
    });
  } catch {
    throw new Error(PRINT_FAILURE);
  }

  if (!response.ok) {
    let message = PRINT_FAILURE;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body?.error?.message) {
        message = body.error.message;
      }
    } catch {
      // Corps illisible : le repli français reste affiché.
    }
    throw new Error(message);
  }

  let opened: unknown;
  try {
    const body = (await response.json()) as { opened?: unknown };
    opened = body.opened;
  } catch {
    throw new Error(PRINT_FAILURE);
  }

  if (opened === true) {
    return 'opened';
  }
  if (opened === false) {
    return 'save';
  }
  throw new Error(PRINT_FAILURE);
}
