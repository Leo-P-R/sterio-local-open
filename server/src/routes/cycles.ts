/**
 * Routes REST — cycles de stérilisation (plan §1.5, PRD §6.1 / §6.5).
 *
 * Préfixe : `/api/cycles`
 * - M3 : création et consultation par identifiant
 * - M4 : génération PDF étiquettes et rapport
 * - M5 : liste filtrée, modification, suppression, pièces jointes
 * - Export CSV : une ligne par exemplaire (import logiciels tiers d’étiquettes)
 */

import type { Readable } from 'node:stream';

import type { FastifyInstance } from 'fastify';
import type {
  CreateCycleInput,
  Cycle,
  CycleListResponse,
  CycleStatus,
  UpdateCycleInput,
  Attachment,
  RenameAttachmentInput,
} from '@sterio/shared';
import {
  MAX_ATTACHMENT_FILES_PER_REQUEST,
  MAX_ATTACHMENT_SIZE_BYTES,
} from '@sterio/shared';

import { getDb } from '../db/index.js';
import {
  createCycle,
  deleteCycle,
  getCycleById,
  listCycles,
  updateCycle,
} from '../services/cycles.js';
import {
  addAttachments,
  deleteAttachment,
  getAttachmentById,
  listAttachments,
  renameAttachment,
  type IncomingAttachmentFile,
} from '../services/attachments.js';
import { generateLabelsPdf } from '../pdf/labels.js';
import { generateReportPdf } from '../pdf/report.js';
import { generateCycleCsv } from '../csv/cycle-export.js';
import { requireUserId } from '../user-context.js';
import { parseIdParam } from '../utils/params.js';
import { AppError } from '../errors.js';
import { getStorage, StorageNotFoundError } from '../storage/index.js';

/** Schéma Fastify pour la création / modification d’un cycle. */
const cycleBodySchema = {
  type: 'object',
  required: [
    'cycleDate',
    'cycleNumber',
    'sterilizerId',
    'operatorId',
    'checklistValidated',
    'items',
  ],
  additionalProperties: false,
  properties: {
    cycleDate: { type: 'string', minLength: 10 },
    cycleNumber: { type: 'integer', minimum: 1 },
    sterilizerId: { type: 'integer', minimum: 1 },
    operatorId: { type: 'integer', minimum: 1 },
    checklistValidated: { type: 'boolean' },
    nonconformityReason: { type: 'string' },
    mode: { type: 'string', enum: ['normal', 'test'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['deviceId', 'quantity'],
        additionalProperties: false,
        properties: {
          deviceId: { type: 'integer', minimum: 1 },
          quantity: { type: 'integer', minimum: 1 },
        },
      },
    },
  },
} as const;

/** Parse un entier optionnel depuis une query string. */
function parseOptionalInt(raw: string | undefined, label: string): number | undefined {
  if (raw == null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(`${label} invalide.`, 400, 'VALIDATION_ERROR');
  }
  return num;
}

/**
 * Construit un en-tête Content-Disposition sûr pour les noms Unicode.
 * ASCII de repli + filename*=UTF-8''… (évite ERR_INVALID_CHAR → 500).
 */
function buildContentDisposition(
  filename: string,
  disposition: 'inline' | 'attachment' = 'inline',
): string {
  const asciiFallback =
    filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'fichier';
  const encoded = encodeURIComponent(filename);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Enregistre les routes de cycles, PDF et pièces jointes.
 */
export async function cycleRoutes(app: FastifyInstance): Promise<void> {
  /** Connexion Drizzle à la requête (pas de cache de handle). */
  const db = () => getDb();

  /**
   * Liste paginée + filtres combinables (tableau de bord).
   */
  app.get<{
    Querystring: {
      dateFrom?: string;
      dateTo?: string;
      sterilizerId?: string;
      operatorId?: string;
      status?: string;
      cycleNumber?: string;
      deviceId?: string;
      device?: string;
      page?: string;
      pageSize?: string;
    };
  }>('/api/cycles', async (request): Promise<CycleListResponse> => {
    const q = request.query;
    const status = q.status as CycleStatus | undefined;
    if (status && !['conforme', 'non_conforme', 'test'].includes(status)) {
      throw new AppError('Statut de cycle invalide.', 400, 'VALIDATION_ERROR');
    }

    return await listCycles(db(), requireUserId(request), {
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
      sterilizerId: parseOptionalInt(q.sterilizerId, 'Stérilisateur'),
      operatorId: parseOptionalInt(q.operatorId, 'Opérateur'),
      status,
      cycleNumber: parseOptionalInt(q.cycleNumber, 'Numéro de cycle'),
      deviceId: parseOptionalInt(q.deviceId, 'Dispositif'),
      device: q.device,
      page: parseOptionalInt(q.page, 'Page') ?? 1,
      pageSize: parseOptionalInt(q.pageSize, 'Taille de page') ?? 20,
    });
  });

  app.post<{ Body: CreateCycleInput }>(
    '/api/cycles',
    { schema: { body: cycleBodySchema } },
    async (request, reply): Promise<Cycle> => {
      const cycle = await createCycle(db(), requireUserId(request), request.body);
      void reply.status(201);
      return cycle;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/cycles/:id',
    async (request): Promise<Cycle> => {
      return await getCycleById(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  app.put<{ Params: { id: string }; Body: UpdateCycleInput }>(
    '/api/cycles/:id',
    { schema: { body: cycleBodySchema } },
    async (request): Promise<Cycle> => {
      return await updateCycle(db(), requireUserId(request), parseIdParam(request.params.id), request.body);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/cycles/:id',
    async (request, reply): Promise<void> => {
      await deleteCycle(db(), requireUserId(request), parseIdParam(request.params.id));
      void reply.status(204);
    },
  );

  /**
   * PDF d’étiquettes — cycles conformes (1 page / exemplaire) ou de test
   * (1 page textuelle, sans code). Refusé pour non conforme (PRD §8.2).
   */
  app.get<{ Params: { id: string } }>(
    '/api/cycles/:id/labels.pdf',
    async (request, reply) => {
      const cycleId = parseIdParam(request.params.id);
      const { bytes, filename } = await generateLabelsPdf(db(), requireUserId(request), cycleId);
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(Buffer.from(bytes));
    },
  );

  /**
   * PDF rapport A4 — disponible pour tous les statuts (PRD §8.1).
   */
  app.get<{ Params: { id: string } }>(
    '/api/cycles/:id/report.pdf',
    async (request, reply) => {
      const cycleId = parseIdParam(request.params.id);
      const { bytes, filename } = await generateReportPdf(db(), requireUserId(request), cycleId);
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(Buffer.from(bytes));
    },
  );

  /**
   * Export CSV du cycle — 1 ligne par exemplaire (séparateur `;`, UTF-8 BOM).
   * Toujours un CSV valide (en-tête seul si aucune instance) ; l’UI grise le bouton.
   */
  app.get<{ Params: { id: string } }>(
    '/api/cycles/:id/export.csv',
    async (request, reply) => {
      const cycleId = parseIdParam(request.params.id);
      const { bytes, filename } = await generateCycleCsv(db(), requireUserId(request), cycleId);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(bytes);
    },
  );

  /**
   * Liste des pièces jointes d’un cycle.
   */
  app.get<{ Params: { id: string } }>(
    '/api/cycles/:id/attachments',
    async (request): Promise<Attachment[]> => {
      return await listAttachments(db(), requireUserId(request), parseIdParam(request.params.id));
    },
  );

  /**
   * Dépôt multipart (un ou plusieurs fichiers JPG/PNG/PDF).
   * Limite : MAX_ATTACHMENT_FILES_PER_REQUEST fichiers par requête (mémoire).
   */
  app.post<{ Params: { id: string } }>(
    '/api/cycles/:id/attachments',
    async (request, reply): Promise<Attachment[]> => {
      const cycleId = parseIdParam(request.params.id);
      const files: IncomingAttachmentFile[] = [];

      // Limite per-requête 20 Mo : le plugin global autorise 2 Gio pour l’import ZIP (I3).
      const parts = request.parts({
        limits: { fileSize: MAX_ATTACHMENT_SIZE_BYTES },
      });
      for await (const part of parts) {
        if (part.type !== 'file') {
          continue;
        }
        if (files.length >= MAX_ATTACHMENT_FILES_PER_REQUEST) {
          throw new AppError(
            `Trop de fichiers dans une même requête (maximum ${MAX_ATTACHMENT_FILES_PER_REQUEST}).`,
            400,
            'VALIDATION_ERROR',
          );
        }
        // Lecture en buffer : validation magic-bytes avant `put` storage.
        // Limite de fichiers réduite à 10 pour contenir la mémoire (M6).
        const buffer = await part.toBuffer();
        files.push({
          originalFilename: part.filename || 'fichier',
          mimeType: part.mimetype || 'application/octet-stream',
          buffer,
        });
      }

      const created = await addAttachments(db(), requireUserId(request), cycleId, files);
      void reply.status(201);
      return created;
    },
  );

  /**
   * Sert le fichier d’une pièce jointe en flux, MIME contrôlé côté serveur.
   */
  app.get<{ Params: { id: string } }>(
    '/api/attachments/:id/file',
    async (request, reply) => {
      const attachment = await getAttachmentById(
        db(),
        requireUserId(request),
        parseIdParam(request.params.id),
      );

      if (attachment.storedPath.startsWith('pending:')) {
        throw new AppError(
          'Le fichier de la pièce jointe est introuvable.',
          404,
          'NOT_FOUND',
        );
      }

      let stream: Readable;
      try {
        stream = await getStorage().getStream(attachment.storedPath);
      } catch (error) {
        if (error instanceof StorageNotFoundError) {
          throw new AppError(
            'Le fichier de la pièce jointe est introuvable.',
            404,
            'NOT_FOUND',
          );
        }
        throw error;
      }

      return reply
        .header('Content-Type', attachment.mimeType)
        .header('X-Content-Type-Options', 'nosniff')
        .header(
          'Content-Disposition',
          buildContentDisposition(attachment.originalFilename, 'inline'),
        )
        .header('Content-Length', String(attachment.sizeBytes))
        .send(stream);
    },
  );

  /**
   * Renommage du stem d’une pièce jointe (extension figée, unicité dans le cycle).
   * Ne modifie pas l’objet de stockage — seul le nom d’affichage change.
   */
  app.patch<{ Params: { id: string }; Body: RenameAttachmentInput }>(
    '/api/attachments/:id',
    {
      schema: {
        body: {
          type: 'object',
          required: ['stem'],
          additionalProperties: false,
          properties: {
            stem: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
      },
    },
    async (request): Promise<Attachment> => {
      return await renameAttachment(
        db(),
        requireUserId(request),
        parseIdParam(request.params.id),
        request.body.stem,
      );
    },
  );

  /**
   * Suppression d’une pièce jointe (métadonnées + fichier).
   */
  app.delete<{ Params: { id: string } }>(
    '/api/attachments/:id',
    async (request, reply): Promise<void> => {
      await deleteAttachment(db(), requireUserId(request), parseIdParam(request.params.id));
      void reply.status(204);
    },
  );
}
