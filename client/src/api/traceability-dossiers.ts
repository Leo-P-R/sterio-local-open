/**
 * Client API — dossiers de traçabilité patient (PRD §6.7).
 */

import type {
  CreateTraceabilityDossierInput,
  TraceabilityDossier,
  TraceabilityDossierListFilters,
  TraceabilityDossierListResponse,
} from '@sterio/shared';

import { downloadBlob } from './download';
import { requestJson } from './request';

/** Liste paginée avec recherche libre. */
export function fetchTraceabilityDossiers(
  filters: TraceabilityDossierListFilters = {},
): Promise<TraceabilityDossierListResponse> {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  const qs = params.toString();
  return requestJson<TraceabilityDossierListResponse>(
    `/api/traceability-dossiers${qs ? `?${qs}` : ''}`,
  );
}

/** Crée un dossier (one-shot) et retourne le détail. */
export function createTraceabilityDossier(
  input: CreateTraceabilityDossierInput,
): Promise<TraceabilityDossier> {
  return requestJson<TraceabilityDossier>('/api/traceability-dossiers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Supprime un dossier. */
export async function deleteTraceabilityDossier(id: number): Promise<void> {
  await requestJson<void>(`/api/traceability-dossiers/${id}`, {
    method: 'DELETE',
  });
}

/** Propose l’enregistrement du PDF du dossier. */
export function downloadTraceabilityDossierPdf(
  id: number,
  dossierCode: string,
): Promise<void> {
  return downloadBlob(
    `/api/traceability-dossiers/${id}/report.pdf`,
    `dossier-${dossierCode}.pdf`,
  );
}
