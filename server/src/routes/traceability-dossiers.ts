/**
 * Routes REST — dossiers de traçabilité patient (PRD §6.7, §8.3).
 *
 * Préfixe : `/api/traceability-dossiers`
 */

import type { FastifyInstance } from 'fastify';
import type {
  CreateTraceabilityDossierInput,
  TraceabilityDossier,
  TraceabilityDossierListResponse,
} from '@sterio/shared';

import { getDb } from '../db/index.js';
import { generateTraceabilityDossierPdf } from '../pdf/traceability-dossier.js';
import {
  createTraceabilityDossier,
  deleteTraceabilityDossier,
  getTraceabilityDossierById,
  listTraceabilityDossiers,
} from '../services/traceability-dossiers.js';
import { parseIdParam } from '../utils/params.js';
import { requireUserId } from '../user-context.js';

/** Schéma du corps de création. */
const createBodySchema = {
  type: 'object',
  required: [
    'patientLastName',
    'patientFirstName',
    'patientBirthDate',
    'uniqueIds',
  ],
  additionalProperties: false,
  properties: {
    patientLastName: { type: 'string', minLength: 1 },
    patientFirstName: { type: 'string', minLength: 1 },
    patientBirthDate: { type: 'string', minLength: 1 },
    uniqueIds: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1 },
    },
  },
} as const;

/** Schéma query string de la liste. */
const listQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    q: { type: 'string' },
    page: { type: 'string' },
    pageSize: { type: 'string' },
  },
} as const;

/**
 * Parse un entier de query optionnel (≥ 1).
 */
function parseOptionalPositiveInt(
  raw: string | undefined,
  fallback: number,
): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return n;
}

/**
 * Enregistre les routes CRUD + PDF des dossiers de traçabilité.
 */
export async function traceabilityDossierRoutes(
  app: FastifyInstance,
): Promise<void> {
  const db = () => getDb();

  app.get<{ Querystring: { q?: string; page?: string; pageSize?: string } }>(
    '/api/traceability-dossiers',
    { schema: { querystring: listQuerySchema } },
    async (request): Promise<TraceabilityDossierListResponse> => {
      return await listTraceabilityDossiers(db(), requireUserId(request), {
        q: request.query.q,
        page: parseOptionalPositiveInt(request.query.page, 1),
        pageSize: parseOptionalPositiveInt(request.query.pageSize, 20),
      });
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/traceability-dossiers/:id',
    async (request): Promise<TraceabilityDossier> => {
      return await getTraceabilityDossierById(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.post<{ Body: CreateTraceabilityDossierInput }>(
    '/api/traceability-dossiers',
    { schema: { body: createBodySchema } },
    async (request, reply): Promise<TraceabilityDossier> => {
      const dossier = await createTraceabilityDossier(db(), requireUserId(request), request.body);
      void reply.status(201);
      return dossier;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/traceability-dossiers/:id/report.pdf',
    async (request, reply) => {
      const dossierId = parseIdParam(request.params.id);
      const { bytes, filename } = await generateTraceabilityDossierPdf(
        db(),
        requireUserId(request),
        dossierId,
      );
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(Buffer.from(bytes));
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/traceability-dossiers/:id',
    async (request, reply) => {
      await deleteTraceabilityDossier(db(), requireUserId(request), parseIdParam(request.params.id));
      return reply.status(204).send();
    },
  );
}
