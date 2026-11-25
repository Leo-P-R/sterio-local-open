/**
 * Erreurs HTTP normalisées pour l’API Stério.
 *
 * Toutes les réponses d’erreur suivent le contrat partagé `@sterio/shared` :
 * `{ error: { code, message } }` avec un message en français pour l’utilisateur.
 *
 * Codes métier import / restauration :
 * - `RESTORE_IN_PROGRESS` (503) — restauration en cours, API bloquée ;
 * - `INVALID_ARCHIVE` (400) — archive ZIP invalide ou structure incorrecte ;
 * - `RESTORE_FAILED` (500) — échec technique du remplacement des fichiers.
 */

import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

/** Erreur applicative avec code métier et statut HTTP. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'APP_ERROR') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Archive ZIP invalide (structure, contenu ou format non conforme).
 */
export function invalidArchiveError(message: string): AppError {
  return new AppError(message, 400, 'INVALID_ARCHIVE');
}

/**
 * Échec technique de la restauration (disque, base, pièces jointes).
 */
export function restoreFailedError(message: string): AppError {
  return new AppError(message, 500, 'RESTORE_FAILED');
}

/** Message 409 en cas de collision d’identifiant unique (création ou édition). */
export const UNIQUE_ID_CONFLICT_MESSAGE =
  'Un exemplaire avec le même identifiant existe déjà pour cette date, ce stérilisateur et ce numéro de cycle. Vérifiez le numéro de cycle ou corrigez le compteur dans le module Stérilisateurs.';

/**
 * Détecte une violation de contrainte UNIQUE PostgreSQL (ex. identifiant dupliqué).
 * Code SQLSTATE 23505 = unique_violation. Reconnaît aussi les erreurs PGlite.
 */
export function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const pgError = error as Error & { code?: string; cause?: unknown };
  if (
    pgError.code === '23505' ||
    pgError.message.includes('duplicate key') ||
    pgError.message.includes('unique constraint')
  ) {
    return true;
  }
  if (pgError.cause !== undefined) {
    return isUniqueConstraintError(pgError.cause);
  }
  return false;
}

/**
 * Remonte une AppError éventuellement enveloppée (cause Fastify / Promise).
 */
function unwrapAppError(error: unknown): AppError | null {
  let current: unknown = error;
  const seen = new Set<unknown>();
  while (current && typeof current === 'object' && !seen.has(current)) {
    if (current instanceof AppError) {
      return current;
    }
    seen.add(current);
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * Payload déjà au format `{ error: { code, message } }` (objet jeté tel quel).
 */
function nestedApiError(error: unknown): { code: string; message: string } | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const payload = error as { error?: { code?: unknown; message?: unknown } };
  if (typeof payload.error?.code === 'string' && typeof payload.error?.message === 'string') {
    return { code: payload.error.code, message: payload.error.message };
  }
  return null;
}

/**
 * Erreur de validation Fastify (schéma de route ou parseur JSON).
 */
function isFastifyValidationError(
  error: FastifyError & { validation?: unknown; code?: string },
): boolean {
  if (error.validation) {
    return true;
  }
  const code = error.code ?? '';
  return (
    code === 'FST_ERR_VALIDATION' ||
    code === 'FST_ERR_CTP_EMPTY_JSON_BODY' ||
    code === 'FST_ERR_CTP_INVALID_JSON_BODY' ||
    code.startsWith('FST_ERR_CTP_')
  );
}

/** Réponses 4xx génériques — jamais le texte interne Fastify. */
function safeClientError(statusCode: number): { code: string; message: string } | null {
  switch (statusCode) {
    case 401:
      return { code: 'UNAUTHORIZED', message: 'Accès non autorisé.' };
    case 403:
      return { code: 'FORBIDDEN', message: 'Accès refusé.' };
    case 404:
      return {
        code: 'NOT_FOUND',
        message: 'La ressource demandée est introuvable.',
      };
    default:
      return null;
  }
}

/**
 * Gestionnaire d’erreurs Fastify global.
 * Convertit AppError, erreurs de validation et erreurs inattendues en JSON.
 */
export function errorHandler(
  error: FastifyError | Error,
  _request: FastifyRequest,
  reply: FastifyReply,
): void {
  const appError = unwrapAppError(error);
  if (appError) {
    void reply.status(appError.statusCode).send({
      error: {
        code: appError.code,
        message: appError.message,
      },
    });
    return;
  }

  // Collision d’identifiant unique en base → conflit métier explicite (PRD §7.1).
  if (isUniqueConstraintError(error)) {
    void reply.status(409).send({
      error: {
        code: 'CONFLICT',
        message: UNIQUE_ID_CONFLICT_MESSAGE,
      },
    });
    return;
  }

  // Dépassement de taille multipart → message clair (20 Mo).
  if (isFileTooLargeError(error)) {
    void reply.status(413).send({
      error: {
        code: 'FILE_TOO_LARGE',
        message: 'Le fichier dépasse la taille maximale autorisée (20 Mo).',
      },
    });
    return;
  }

  const fastifyError = error as FastifyError & {
    statusCode?: number;
    validation?: unknown;
    code?: string;
  };
  const statusCode = typeof fastifyError.statusCode === 'number' ? fastifyError.statusCode : 500;

  if (isFastifyValidationError(fastifyError)) {
    void reply.status(400).send({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Les données envoyées sont invalides.',
      },
    });
    return;
  }

  const nested = nestedApiError(error);
  if (nested && statusCode >= 400 && statusCode < 600) {
    void reply.status(statusCode).send({ error: nested });
    return;
  }

  const safe4xx = safeClientError(statusCode);
  if (safe4xx) {
    void reply.status(statusCode).send({ error: safe4xx });
    return;
  }

  console.error('[sterio] Erreur serveur non gérée :', error);
  void reply.status(statusCode >= 400 ? statusCode : 500).send({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Une erreur interne est survenue.',
    },
  });
}

/**
 * Détecte une erreur de taille de fichier multipart (limite 20 Mo).
 */
function isFileTooLargeError(error: FastifyError | Error): boolean {
  const err = error as FastifyError & { code?: string };
  if (err.statusCode === 413) {
    return true;
  }
  const code = err.code ?? '';
  if (code === 'FST_REQ_FILE_TOO_LARGE' || code === 'REQ_FILE_TOO_LARGE' || code === 'FST_FILES_LIMIT') {
    return true;
  }
  return /file.*(too large|size limit)|Request File too large/i.test(err.message);
}

/**
 * Gestionnaire 404 — route ou ressource inconnue.
 * Garantit la même enveloppe JSON que les autres erreurs API.
 */
export function notFoundHandler(_request: FastifyRequest, reply: FastifyReply): void {
  void reply.status(404).send({
    error: {
      code: 'NOT_FOUND',
      message: 'La ressource demandée est introuvable.',
    },
  });
}
