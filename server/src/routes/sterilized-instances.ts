/**
 * Routes REST — recherche d’exemplaires stérilisés (autocomplete dossiers).
 *
 * Préfixe : `/api/sterilized-instances`
 */

import type { FastifyInstance } from 'fastify';
import type { SterilizedInstanceSearchHit } from '@sterio/shared';

import { getDb } from '../db/index.js';
import {
  searchSterilizedInstances,
  STERILIZED_INSTANCE_SEARCH_DEFAULT_LIMIT,
  STERILIZED_INSTANCE_SEARCH_MAX_LIMIT,
} from '../services/sterilized-instances.js';
import { AppError } from '../errors.js';
import { requireUserId } from '../user-context.js';

/** Schéma query string de la recherche autocomplete. */
const searchQuerySchema = {
  type: 'object',
  required: ['q'],
  additionalProperties: false,
  properties: {
    q: { type: 'string', minLength: 1 },
    limit: { type: 'string' },
  },
} as const;

/**
 * Enregistre la route de recherche d’exemplaires.
 */
export async function sterilizedInstanceRoutes(
  app: FastifyInstance,
): Promise<void> {
  const db = () => getDb();

  app.get<{ Querystring: { q?: string; limit?: string } }>(
    '/api/sterilized-instances',
    { schema: { querystring: searchQuerySchema } },
    async (request): Promise<SterilizedInstanceSearchHit[]> => {
      const q = request.query.q ?? '';
      let limit = STERILIZED_INSTANCE_SEARCH_DEFAULT_LIMIT;
      if (request.query.limit !== undefined) {
        const parsed = Number(request.query.limit);
        if (!Number.isInteger(parsed) || parsed < 1) {
          throw new AppError('Paramètre limit invalide.', 400, 'VALIDATION_ERROR');
        }
        limit = Math.min(parsed, STERILIZED_INSTANCE_SEARCH_MAX_LIMIT);
      }
      return await searchSterilizedInstances(db(), requireUserId(request), q, limit);
    },
  );
}
