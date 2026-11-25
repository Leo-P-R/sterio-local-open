/**
 * Contexte de requête : le cabinet local.
 *
 * Le hook HTTP pose `userId` sur chaque route `/api/*` (plus petit id).
 * Les routes et services continuent d'appeler `requireUserId` et de
 * filtrer par `user_id`.
 */

import type { FastifyRequest } from 'fastify';

import { AppError } from './errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Cabinet courant — injecté par le hook sur `/api/*`. */
    userId?: number;
  }
}

/**
 * Identifiant du cabinet, garanti sur une route métier.
 * Le hook le pose avant le handler. S'il manque, le démarrage n'a pas
 * créé la ligne locale.
 */
export function requireUserId(request: FastifyRequest): number {
  const id = request.userId;
  if (id === undefined) {
    throw new AppError(
      'Le cabinet local n’est pas initialisé.',
      503,
      'LOCAL_USER_MISSING',
    );
  }
  return id;
}
