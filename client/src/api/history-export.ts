/**
 * Client API — export documentaire de l’historique (PDF + PJ + index).
 *
 * Flux : démarrer un job → poller la progression → enregistrer le ZIP.
 */

import type {
  HistoryExportJobStatus,
  HistoryExportStartResponse,
} from '@sterio/shared';

import { downloadBlob } from './download';
import { requestJson } from './request';

/** Intervalle de polling de la jauge (ms). */
const POLL_INTERVAL_MS = 400;

/**
 * Démarre la génération de l’archive documentaire côté serveur.
 */
export function startHistoryExport(): Promise<HistoryExportStartResponse> {
  return requestJson<HistoryExportStartResponse>('/api/history-export', {
    method: 'POST',
  });
}

/**
 * Lit l’état / la progression d’un job d’export historique.
 */
export function fetchHistoryExportStatus(
  jobId: string,
): Promise<HistoryExportJobStatus> {
  return requestJson<HistoryExportJobStatus>(
    `/api/history-export/${encodeURIComponent(jobId)}`,
  );
}

/**
 * Propose l’enregistrement du ZIP une fois le job `ready`.
 */
export async function downloadHistoryExportFile(jobId: string): Promise<void> {
  const fallback = `sterio-historique.zip`;
  await downloadBlob(
    `/api/history-export/${encodeURIComponent(jobId)}/file`,
    fallback,
  );
}

/**
 * Libellé FR d’une phase pour la modale de progression.
 */
export function historyExportPhaseLabel(
  phase: HistoryExportJobStatus['phase'],
): string {
  switch (phase) {
    case 'listing':
      return 'Recensement des cycles…';
    case 'reports':
      return 'Génération des rapports PDF…';
    case 'attachments':
      return 'Copie des pièces jointes…';
    case 'zipping':
      return 'Finalisation de l’archive…';
    case 'ready':
      return 'Archive prête.';
    case 'failed':
      return 'Échec de la génération.';
  }
}

/**
 * Pourcentage 0–100 pour la jauge (phases pondérées).
 */
export function historyExportProgressPercent(
  status: HistoryExportJobStatus,
): number {
  if (status.status === 'ready' || status.phase === 'ready') {
    return 100;
  }
  if (status.status === 'failed') {
    return 0;
  }
  const total = Math.max(status.total, 1);
  const ratio = Math.min(1, Math.max(0, status.current / total));

  switch (status.phase) {
    case 'listing':
      return status.total > 0 ? 2 : 1;
    case 'reports':
      return Math.round(5 + ratio * 50);
    case 'attachments':
      return Math.round(55 + ratio * 35);
    case 'zipping':
      return 95;
    default:
      return Math.round(ratio * 100);
  }
}

export interface RunHistoryExportOptions {
  /** Appelé à chaque tick de progression (pour la jauge). */
  onProgress?: (status: HistoryExportJobStatus) => void;
  /** Signal d’abandon du polling (la génération serveur continue). */
  signal?: AbortSignal;
}

/**
 * Enchaîne démarrage → polling → enregistrement jusqu’à succès ou erreur.
 */
export async function runHistoryExport(
  options: RunHistoryExportOptions = {},
): Promise<void> {
  const { jobId } = await startHistoryExport();

  const wait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const timer = window.setTimeout(() => resolve(), ms);
      options.signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true },
      );
    });

  let status = await fetchHistoryExportStatus(jobId);
  options.onProgress?.(status);

  while (status.status === 'running') {
    await wait(POLL_INTERVAL_MS);
    status = await fetchHistoryExportStatus(jobId);
    options.onProgress?.(status);
  }

  if (status.status === 'failed') {
    throw new Error(
      status.error ??
        'Impossible de générer l’archive documentaire de l’historique.',
    );
  }

  await downloadHistoryExportFile(jobId);
}
