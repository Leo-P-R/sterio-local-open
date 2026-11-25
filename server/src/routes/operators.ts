/**
 * Routes REST — opérateurs de stérilisation (plan §1.5, PRD §6.4).
 *
 * Préfixe : `/api/operators`
 */

import type { FastifyInstance } from 'fastify';
import type {
  CreateOperatorInput,
  Operator,
  UpdateOperatorInput,
} from '@sterio/shared';

import { getDb } from '../db/index.js';
import {
  archiveOperator,
  createOperator,
  getOperatorById,
  listOperators,
  unarchiveOperator,
  updateOperator,
} from '../services/operators.js';
import { parseIdParam } from '../utils/params.js';
import { requireUserId } from '../user-context.js';

/** Schéma Fastify pour la création / renommage d’un opérateur. */
const operatorBodySchema = {
  type: 'object',
  required: ['name'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1 },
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
 * Enregistre les routes CRUD et archivage des opérateurs.
 */
export async function operatorRoutes(app: FastifyInstance): Promise<void> {
  /** Connexion Drizzle à la requête (pas de cache de handle). */
  const db = () => getDb();

  app.get<{ Querystring: { activeOnly?: string } }>(
    '/api/operators',
    { schema: { querystring: listQuerySchema } },
    async (request): Promise<Operator[]> => {
      const activeOnly = request.query.activeOnly === 'true';
      return await listOperators(db(), requireUserId(request), activeOnly);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/operators/:id',
    async (request): Promise<Operator> => {
      return await getOperatorById(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.post<{ Body: CreateOperatorInput }>(
    '/api/operators',
    { schema: { body: operatorBodySchema } },
    async (request, reply): Promise<Operator> => {
      const operator = await createOperator(db(), requireUserId(request), request.body);
      void reply.status(201);
      return operator;
    },
  );

  app.put<{ Params: { id: string }; Body: UpdateOperatorInput }>(
    '/api/operators/:id',
    { schema: { body: operatorBodySchema } },
    async (request): Promise<Operator> => {
      return await updateOperator(db(), requireUserId(request), parseIdParam(request.params.id), request.body);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/operators/:id/archive',
    async (request): Promise<Operator> => {
      return await archiveOperator(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/operators/:id/unarchive',
    async (request): Promise<Operator> => {
      return await unarchiveOperator(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );
}
