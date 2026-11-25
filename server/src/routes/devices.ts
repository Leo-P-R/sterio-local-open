/**
 * Routes REST — catalogue des dispositifs médicaux (plan §1.5, PRD §6.2).
 *
 * Préfixe : `/api/devices`
 * Query `activeOnly=true` : ne retourne que les dispositifs non archivés (préparation M3).
 */

import type { FastifyInstance } from 'fastify';
import type {
  CreateDeviceInput,
  Device,
  UpdateDeviceInput,
} from '@sterio/shared';

import { getDb } from '../db/index.js';
import {
  archiveDevice,
  createDevice,
  getDeviceById,
  listDevices,
  unarchiveDevice,
  updateDevice,
} from '../services/devices.js';
import { parseIdParam } from '../utils/params.js';
import { requireUserId } from '../user-context.js';

/**
 * Schéma Fastify partagé pour la création / mise à jour d’un dispositif.
 * `category` est facultative (informative) — absence ou `""` acceptées.
 */
const deviceBodySchema = {
  type: 'object',
  required: ['name', 'dluDays'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1 },
    category: { type: 'string' },
    dluDays: { type: 'integer', minimum: 1 },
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
 * Enregistre les routes CRUD et archivage des dispositifs.
 */
export async function deviceRoutes(app: FastifyInstance): Promise<void> {
  /** Connexion Drizzle à la requête (pas de cache de handle). */
  const db = () => getDb();

  app.get<{ Querystring: { activeOnly?: string } }>(
    '/api/devices',
    { schema: { querystring: listQuerySchema } },
    async (request): Promise<Device[]> => {
      const activeOnly = request.query.activeOnly === 'true';
      return await listDevices(db(), requireUserId(request), activeOnly);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/devices/:id',
    async (request): Promise<Device> => {
      return await getDeviceById(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.post<{ Body: CreateDeviceInput }>(
    '/api/devices',
    { schema: { body: deviceBodySchema } },
    async (request, reply): Promise<Device> => {
      const device = await createDevice(db(), requireUserId(request), request.body);
      void reply.status(201);
      return device;
    },
  );

  app.put<{ Params: { id: string }; Body: UpdateDeviceInput }>(
    '/api/devices/:id',
    { schema: { body: deviceBodySchema } },
    async (request): Promise<Device> => {
      return await updateDevice(db(), requireUserId(request), parseIdParam(request.params.id), request.body);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/devices/:id/archive',
    async (request): Promise<Device> => {
      return await archiveDevice(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/devices/:id/unarchive',
    async (request): Promise<Device> => {
      return await unarchiveDevice(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );
}
