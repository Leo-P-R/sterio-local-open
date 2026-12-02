/**
 * Client API — cycles de stérilisation (PRD §6.1, §6.5, §8) et export CSV.
 */

import type {
  Attachment,
  CreateCycleInput,
  CurrentMonthStats,
  Cycle,
  CycleListFilters,
  CycleListResponse,
  UpdateCycleInput,
} from '@sterio/shared';

import { downloadBlob } from './download';
import { apiFetch, requestJson } from './request';

/** Crée un nouveau cycle de stérilisation. */
export function createCycle(input: CreateCycleInput): Promise<Cycle> {
  return requestJson<Cycle>('/api/cycles', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Récupère un cycle enregistré par son identifiant. */
export function fetchCycle(id: number): Promise<Cycle> {
  return requestJson<Cycle>(`/api/cycles/${id}`);
}

/**
 * Liste paginée des cycles avec filtres combinables (tableau de bord).
 */
export function fetchCycles(filters: CycleListFilters = {}): Promise<CycleListResponse> {
  const params = new URLSearchParams();
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.sterilizerId != null) params.set('sterilizerId', String(filters.sterilizerId));
  if (filters.operatorId != null) params.set('operatorId', String(filters.operatorId));
  if (filters.status) params.set('status', filters.status);
  if (filters.cycleNumber != null) params.set('cycleNumber', String(filters.cycleNumber));
  if (filters.deviceId != null) params.set('deviceId', String(filters.deviceId));
  if (filters.device) params.set('device', filters.device);
  if (filters.page != null) params.set('page', String(filters.page));
  if (filters.pageSize != null) params.set('pageSize', String(filters.pageSize));

  const query = params.toString();
  return requestJson<CycleListResponse>(
    `/api/cycles${query ? `?${query}` : ''}`,
  );
}

/** Statistiques du mois calendaire en cours. */
export function fetchCurrentMonthStats(): Promise<CurrentMonthStats> {
  return requestJson<CurrentMonthStats>('/api/stats/current-month');
}

/** Modifie un cycle existant (PRD §7.6). */
export function updateCycle(id: number, input: UpdateCycleInput): Promise<Cycle> {
  return requestJson<Cycle>(`/api/cycles/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Supprime un cycle et ses pièces jointes. */
export function deleteCycle(id: number): Promise<void> {
  return requestJson<void>(`/api/cycles/${id}`, {
    method: 'DELETE',
  });
}

/** Propose l’enregistrement du PDF d’étiquettes (conforme multi-pages ou test 1 page). */
export function downloadCycleLabelsPdf(id: number, cycleNumber: number): Promise<void> {
  return downloadBlob(
    `/api/cycles/${id}/labels.pdf`,
    `etiquettes-cycle-${cycleNumber}.pdf`,
  );
}

/** Propose l’enregistrement du PDF rapport A4 d’un cycle (PRD §8.1). */
export function downloadCycleReportPdf(id: number, cycleNumber: number): Promise<void> {
  return downloadBlob(
    `/api/cycles/${id}/report.pdf`,
    `rapport-cycle-${cycleNumber}.pdf`,
  );
}

/**
 * Propose l’enregistrement de l’export CSV d’un cycle (1 ligne = 1 exemplaire / étiquette).
 * Destiné à l’import dans un logiciel tiers de génération d’étiquettes.
 */
export function downloadCycleCsv(
  id: number,
  cycleNumber: number,
  cycleDate: string,
): Promise<void> {
  const datePart = cycleDate.slice(0, 10);
  return downloadBlob(
    `/api/cycles/${id}/export.csv`,
    `cycle-${cycleNumber}-${datePart}.csv`,
  );
}

/** Liste les pièces jointes d’un cycle. */
export function fetchAttachments(cycleId: number): Promise<Attachment[]> {
  return requestJson<Attachment[]>(`/api/cycles/${cycleId}/attachments`);
}

/**
 * Dépose un ou plusieurs fichiers (multipart) sur un cycle.
 */
export async function uploadAttachments(
  cycleId: number,
  files: FileList | File[],
): Promise<Attachment[]> {
  const form = new FormData();
  const list = Array.from(files);
  for (const file of list) {
    form.append('files', file, file.name);
  }

  const response = await apiFetch(`/api/cycles/${cycleId}/attachments`, {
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

  return (await response.json()) as Attachment[];
}

/** URL d’aperçu ou d’enregistrement d’une pièce jointe. */
export function attachmentFileUrl(id: number): string {
  return `/api/attachments/${id}/file`;
}

/** Supprime une pièce jointe. */
export function deleteAttachment(id: number): Promise<void> {
  return requestJson<void>(`/api/attachments/${id}`, {
    method: 'DELETE',
  });
}

/**
 * Renomme le stem d’une pièce jointe (extension figée côté serveur).
 */
export function renameAttachment(
  id: number,
  stem: string,
): Promise<Attachment> {
  return requestJson<Attachment>(`/api/attachments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ stem }),
  });
}

/** Propose l’enregistrement d’une pièce jointe. */
export function downloadAttachment(id: number, filename: string): Promise<void> {
  return downloadBlob(attachmentFileUrl(id), filename);
}
