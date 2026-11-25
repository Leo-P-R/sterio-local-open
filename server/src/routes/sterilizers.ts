/**
 * Routes REST — stérilisateurs du cabinet (plan §1.5, PRD §6.3).
 *
 * Préfixe : `/api/sterilizers`
 * Le `short_code` est attribué automatiquement à la création (S01, S02…).
 */

import type { FastifyInstance } from 'fastify';
import type {
  CreateSterilizerInput,
  Sterilizer,
  UpdateSterilizerInput,
} from '@sterio/shared';

import { getDb } from '../db/index.js';
import {
  archiveSterilizer,
  createSterilizer,
  getSterilizerById,
  listSterilizers,
  unarchiveSterilizer,
  updateSterilizer,
} from '../services/sterilizers.js';
import { parseIdParam } from '../utils/params.js';
import { requireUserId } from '../user-context.js';

/** Schéma Fastify pour la création / mise à jour d’un stérilisateur. */
const sterilizerBodySchema = {
  type: 'object',
  required: ['name', 'currentCycleNumber'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1 },
    currentCycleNumber: { type: 'integer', minimum: 0 },
  },
} as const;

/** Schéma de la query string pour le filtrage actifs/archivés. */
const listQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    activeOnly: { type: 'string', enum: ['true', 'false'] },
  },
} as const;

/**
 * Enregistre les routes CRUD et archivage des stérilisateurs.
 */
export async function sterilizerRoutes(app: FastifyInstance): Promise<void> {
  /** Connexion Drizzle à la requête (pas de cache de handle). */
  const db = () => getDb();

  app.get<{ Querystring: { activeOnly?: string } }>(
    '/api/sterilizers',
    { schema: { querystring: listQuerySchema } },
    async (request): Promise<Sterilizer[]> => {
      const activeOnly = request.query.activeOnly === 'true';
      return await listSterilizers(db(), requireUserId(request), activeOnly);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/sterilizers/:id',
    async (request): Promise<Sterilizer> => {
      return await getSterilizerById(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.post<{ Body: CreateSterilizerInput }>(
    '/api/sterilizers',
    { schema: { body: sterilizerBodySchema } },
    async (request, reply): Promise<Sterilizer> => {
      const sterilizer = await createSterilizer(db(), requireUserId(request), request.body);
      void reply.status(201);
      return sterilizer;
    },
  );

  app.put<{ Params: { id: string }; Body: UpdateSterilizerInput }>(
    '/api/sterilizers/:id',
    { schema: { body: sterilizerBodySchema } },
    async (request): Promise<Sterilizer> => {
      return await updateSterilizer(db(), requireUserId(request), parseIdParam(request.params.id), request.body);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/sterilizers/:id/archive',
    async (request): Promise<Sterilizer> => {
      return await archiveSterilizer(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/sterilizers/:id/unarchive',
    async (request): Promise<Sterilizer> => {
      return await unarchiveSterilizer(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );
}
