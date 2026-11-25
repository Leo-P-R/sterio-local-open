/**
 * Client API — restauration depuis une archive ZIP exportée par Stério.
 *
 * Remplace entièrement la base locale et les pièces jointes (PRD §11, import I3).
 */

import type { ImportArchiveResponse } from '@sterio/shared';

import { apiFetch } from './request';

/**
 * Restaure la base de données et les pièces jointes depuis une archive ZIP.
 *
 * L’archive doit être un export Stério valide ; le serveur remplace tout
 * l’historique local — action irréversible.
 */
export async function restoreFromArchive(file: File): Promise<void> {
  const form = new FormData();
  form.append('archive', file, file.name);

  const response = await apiFetch('/api/import', {
    method: 'POST',
    body: form,
  });

  if (!response.ok) {
    let message = `Erreur HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      if (body?.error?.message) {
        message = body.error.message;
      }
    } catch {
      // Corps non JSON.
    }
    throw new Error(message);
  }

  const result = (await response.json()) as ImportArchiveResponse;
  if (!result.ok) {
    throw new Error('La restauration a échoué.');
  }
}
