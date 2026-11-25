/**
 * Route REST — export / sauvegarde complète (plan §1.5, PRD §6.6).
 *
 * `GET /api/export` → archive ZIP horodatée (manifest.json + data.json + attachments/).
 * Dump JSON Postgres portable — pas de `sterio.db` (ADR 003).
 */

import fs from 'node:fs';
import { createReadStream } from 'node:fs';

import type { FastifyInstance } from 'fastify';

import {
  buildExportArchive,
  cleanupExportTempDir,
} from '../services/export.js';
import { requireUserId } from '../user-context.js';

/**
 * Enregistre la route de téléchargement de l’archive de sauvegarde.
 */
export async function exportRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/export', async (request, reply) => {
    const { archivePath, filename, tempDir } = await buildExportArchive(requireUserId(request));

    const stream = createReadStream(archivePath);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      cleanupExportTempDir(tempDir);
    };
    // Nettoyage une fois le flux fichier terminé (succès ou erreur).
    stream.on('close', cleanup);
    stream.on('error', cleanup);

    const stat = fs.statSync(archivePath);
    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Content-Length', String(stat.size))
      .send(stream);
  });
}
