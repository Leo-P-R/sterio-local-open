/**
 * Routes REST — export documentaire de l’historique (post-M6).
 *
 * - `POST /api/history-export` → démarre un job, retourne `{ jobId }`
 * - `GET /api/history-export/:jobId` → progression JSON
 * - `GET /api/history-export/:jobId/file` → ZIP une fois prêt
 */

import fs from 'node:fs';
import { createReadStream } from 'node:fs';

import type { FastifyInstance } from 'fastify';
import type {
  HistoryExportJobStatus,
  HistoryExportStartResponse,
} from '@sterio/shared';

import {
  getHistoryExportJobStatus,
  startHistoryExportJob,
  takeHistoryExportDownload,
} from '../services/history-export-jobs.js';
import { requireUserId } from '../user-context.js';

/**
 * Enregistre les routes d’export documentaire.
 */
export async function historyExportRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/history-export', async (request, reply): Promise<HistoryExportStartResponse> => {
    return reply.code(202).send(startHistoryExportJob(requireUserId(request)));
  });

  app.get<{ Params: { jobId: string } }>(
    '/api/history-export/:jobId',
    async (request): Promise<HistoryExportJobStatus> => {
      return await getHistoryExportJobStatus(requireUserId(request), request.params.jobId);
    },
  );

  app.get<{ Params: { jobId: string } }>(
    '/api/history-export/:jobId/file',
    async (request, reply) => {
      const { archivePath, filename, cleanup } = takeHistoryExportDownload(
        requireUserId(request),
        request.params.jobId,
      );

      const stream = createReadStream(archivePath);
      stream.on('close', cleanup);
      stream.on('error', cleanup);

      const stat = fs.statSync(archivePath);
      return reply
        .header('Content-Type', 'application/zip')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('Content-Length', String(stat.size))
        .send(stream);
    },
  );
}
