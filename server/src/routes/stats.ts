/**
 * Routes REST — statistiques du tableau de bord (plan §1.5, PRD §6.1).
 */

import type { FastifyInstance } from 'fastify';
import type { CurrentMonthStats } from '@sterio/shared';

import { getDb } from '../db/index.js';
import { getCurrentMonthStats } from '../services/cycles.js';
import { requireUserId } from '../user-context.js';

/**
 * Enregistre `GET /api/stats/current-month`.
 */
export async function statsRoutes(app: FastifyInstance): Promise<void> {
  /** Connexion Drizzle à la requête (pas de cache de handle). */
  const db = () => getDb();

  app.get('/api/stats/current-month', async (request): Promise<CurrentMonthStats> => {
    return await getCurrentMonthStats(db(), requireUserId(request));
  });
}
