/**
 * Route santé — vérifie que l’API répond (DoD M1).
 * Préfixe attendu : `/api/health`.
 */

import type { FastifyInstance } from 'fastify';
import type { HealthResponse } from '@sterio/shared';

/**
 * Enregistre la route GET /api/health.
 * Répond `{ status: "ok", timestamp }` sans accès base (sonde légère).
 */
export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async (): Promise<HealthResponse> => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  });
}
