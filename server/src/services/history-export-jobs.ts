/**
 * Gestionnaire de jobs asynchrones pour l'export documentaire d'historique.
 *
 * Un job par user à la fois (Map en mémoire, ADR 003). Le client démarre via
 * `POST`, poll la progression, puis télécharge le ZIP. Les archives non
 * récupérées sont nettoyées après TTL.
 */

import { randomUUID } from 'node:crypto';

import type {
  HistoryExportJobState,
  HistoryExportJobStatus,
  HistoryExportPhase,
} from '@sterio/shared';

import { getDb } from '../db/index.js';
import { AppError } from '../errors.js';
import {
  buildHistoryExportArchive,
  cleanupHistoryExportTempDir,
} from './history-export.js';

/** Durée de conservation d'un ZIP prêt non téléchargé. */
const JOB_TTL_MS = 30 * 60 * 1000;

/** Intervalle de balayage des jobs expirés. */
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

/** État interne d'un job (fichiers temp inclus). */
interface InternalJob {
  id: string;
  userId: number;
  status: HistoryExportJobState;
  phase: HistoryExportPhase;
  current: number;
  total: number;
  error?: string;
  filename?: string;
  archivePath?: string;
  tempDir?: string;
  createdAt: number;
}

/** Jobs courants indexés par userId (au plus un job actif par cabinet). */
const jobsByUserId = new Map<number, InternalJob>();

/** Timer de nettoyage périodique (démarré à la première utilisation). */
let cleanupTimer: ReturnType<typeof setInterval> | null = null;

function ensureCleanupTimer(): void {
  if (cleanupTimer !== null) {
    return;
  }
  cleanupTimer = setInterval(() => {
    purgeExpiredJobs();
  }, CLEANUP_INTERVAL_MS);
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }
}

function purgeExpiredJobs(): void {
  for (const [userId, job] of jobsByUserId.entries()) {
    if (job.status === 'running') {
      continue;
    }
    if (Date.now() - job.createdAt < JOB_TTL_MS) {
      continue;
    }
    disposeJob(job);
    jobsByUserId.delete(userId);
  }
}

function disposeJob(job: InternalJob): void {
  if (job.tempDir) {
    cleanupHistoryExportTempDir(job.tempDir);
  }
}

function getJobForUser(userId: number): InternalJob | undefined {
  return jobsByUserId.get(userId);
}

/**
 * Indique si un export documentaire est en cours pour ce user.
 */
export function isHistoryExportRunning(userId: number): boolean {
  return getJobForUser(userId)?.status === 'running';
}

/**
 * Refuse l'opération si un export historique tourne pour ce user.
 */
export function assertNotHistoryExporting(userId: number): void {
  if (isHistoryExportRunning(userId)) {
    throw new AppError(
      "Un export de l’historique est en cours. Réessayez une fois terminé.",
      503,
      'HISTORY_EXPORT_IN_PROGRESS',
    );
  }
}

function toPublicStatus(job: InternalJob): HistoryExportJobStatus {
  const status: HistoryExportJobStatus = {
    jobId: job.id,
    status: job.status,
    phase: job.phase,
    current: job.current,
    total: job.total,
  };
  if (job.error) {
    status.error = job.error;
  }
  if (job.filename && job.status === 'ready') {
    status.filename = job.filename;
  }
  return status;
}

/**
 * Démarre un nouveau job d'export documentaire pour le user.
 */
export function startHistoryExportJob(userId: number): { jobId: string } {
  ensureCleanupTimer();
  purgeExpiredJobs();

  const currentJob = getJobForUser(userId);
  if (currentJob?.status === 'running') {
    throw new AppError(
      "Un export de l’historique est déjà en cours. Attendez la fin avant d’en lancer un autre.",
      409,
      'HISTORY_EXPORT_BUSY',
    );
  }

  if (currentJob) {
    disposeJob(currentJob);
    jobsByUserId.delete(userId);
  }

  const job: InternalJob = {
    id: randomUUID(),
    userId,
    status: 'running',
    phase: 'listing',
    current: 0,
    total: 0,
    createdAt: Date.now(),
  };
  jobsByUserId.set(userId, job);

  void runHistoryExportJob(job);

  return { jobId: job.id };
}

async function runHistoryExportJob(job: InternalJob): Promise<void> {
  try {
    const result = await buildHistoryExportArchive(getDb(), job.userId, {
      onProgress: (progress) => {
        const current = getJobForUser(job.userId);
        if (!current || current.id !== job.id) {
          return;
        }
        job.phase = progress.phase;
        job.current = progress.current;
        job.total = progress.total;
      },
    });

    const current = getJobForUser(job.userId);
    if (!current || current.id !== job.id) {
      cleanupHistoryExportTempDir(result.tempDir);
      return;
    }

    job.status = 'ready';
    job.phase = 'ready';
    job.current = job.total;
    job.filename = result.filename;
    job.archivePath = result.archivePath;
    job.tempDir = result.tempDir;
    job.createdAt = Date.now();
  } catch (error) {
    const current = getJobForUser(job.userId);
    if (!current || current.id !== job.id) {
      return;
    }
    job.status = 'failed';
    job.phase = 'failed';
    job.error =
      error instanceof AppError
        ? error.message
        : "Impossible de générer l’archive documentaire de l’historique.";
    job.createdAt = Date.now();
  }
}

/**
 * Retourne le statut d'un job pour ce user, ou 404 s'il est inconnu / expiré.
 */
export function getHistoryExportJobStatus(
  userId: number,
  jobId: string,
): HistoryExportJobStatus {
  purgeExpiredJobs();
  const currentJob = getJobForUser(userId);
  if (!currentJob || currentJob.id !== jobId) {
    throw new AppError(
      "Export d’historique introuvable ou expiré. Relancez l’export.",
      404,
      'NOT_FOUND',
    );
  }
  return toPublicStatus(currentJob);
}

export interface HistoryExportDownloadHandle {
  archivePath: string;
  filename: string;
  cleanup: () => void;
}

/**
 * Prépare le téléchargement du ZIP d'un job `ready` pour ce user.
 */
export function takeHistoryExportDownload(
  userId: number,
  jobId: string,
): HistoryExportDownloadHandle {
  purgeExpiredJobs();
  const currentJob = getJobForUser(userId);
  if (!currentJob || currentJob.id !== jobId) {
    throw new AppError(
      "Export d\u2019historique introuvable ou expiré. Relancez l\u2019export.",
      404,
      'NOT_FOUND',
    );
  }
  if (currentJob.status === 'running') {
    throw new AppError(
      "L’export de l’historique n’est pas encore prêt.",
      409,
      'HISTORY_EXPORT_NOT_READY',
    );
  }
  if (currentJob.status === 'failed') {
    throw new AppError(
      currentJob.error ??
        "La génération de l’archive documentaire a échoué.",
      500,
      'INTERNAL_ERROR',
    );
  }
  if (!currentJob.archivePath || !currentJob.filename || !currentJob.tempDir) {
    throw new AppError(
      "Fichier d’export historique indisponible.",
      500,
      'INTERNAL_ERROR',
    );
  }

  const archivePath = currentJob.archivePath;
  const filename = currentJob.filename;
  const tempDir = currentJob.tempDir;

  jobsByUserId.delete(userId);

  let cleaned = false;
  return {
    archivePath,
    filename,
    cleanup: () => {
      if (cleaned) return;
      cleaned = true;
      cleanupHistoryExportTempDir(tempDir);
    },
  };
}

/** Réinitialise l'état des jobs (tests unitaires uniquement). */
export function resetHistoryExportJobsForTests(): void {
  for (const job of jobsByUserId.values()) {
    disposeJob(job);
  }
  jobsByUserId.clear();
}

/**
 * Annule le job d'export historique en cours pour un user (purge RGPD admin).
 */
export function cancelJobsForUser(userId: number): void {
  const job = jobsByUserId.get(userId);
  if (!job) {
    return;
  }
  disposeJob(job);
  jobsByUserId.delete(userId);
}
