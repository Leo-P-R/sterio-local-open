/**
 * Client API — stérilisateurs du cabinet (PRD §6.3).
 */

import type {
  CreateSterilizerInput,
  Sterilizer,
  UpdateSterilizerInput,
} from '@sterio/shared';

import { requestJson } from './request';

/** Liste tous les stérilisateurs (actifs et archivés). */
export function fetchSterilizers(): Promise<Sterilizer[]> {
  return requestJson<Sterilizer[]>('/api/sterilizers');
}

/** Liste uniquement les stérilisateurs actifs. */
export function fetchActiveSterilizers(): Promise<Sterilizer[]> {
  return requestJson<Sterilizer[]>('/api/sterilizers?activeOnly=true');
}

/** Crée un nouveau stérilisateur. */
export function createSterilizer(input: CreateSterilizerInput): Promise<Sterilizer> {
  return requestJson<Sterilizer>('/api/sterilizers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Met à jour un stérilisateur existant. */
export function updateSterilizer(
  id: number,
  input: UpdateSterilizerInput,
): Promise<Sterilizer> {
  return requestJson<Sterilizer>(`/api/sterilizers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Archive un stérilisateur. */
export function archiveSterilizer(id: number): Promise<Sterilizer> {
  return requestJson<Sterilizer>(`/api/sterilizers/${id}/archive`, { method: 'POST' });
}

/** Réactive un stérilisateur archivé. */
export function unarchiveSterilizer(id: number): Promise<Sterilizer> {
  return requestJson<Sterilizer>(`/api/sterilizers/${id}/unarchive`, { method: 'POST' });
}
