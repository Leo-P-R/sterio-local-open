/**
 * Routes du poste — `/api/desktop/*` (R2).
 *
 * L’interface n’a ni preload ni IPC. Version, système, dossiers,
 * ouverture du gestionnaire de fichiers, impression et contrôle de mise
 * à jour passent par ici. Le pont est injecté par le démarrage (Electron
 * ou implémentation neutre). Le serveur ne contacte pas GitHub.
 *
 * Seuls deux dossiers peuvent être ouverts : les données et les journaux.
 * Le corps de la requête ne contient pas de chemin. L’impression écrit
 * elle-même dans le dossier des impressions du poste, puis demande au
 * pont d’ouvrir le PDF.
 */

import type { FastifyInstance } from 'fastify';
import type { DesktopFolderTarget } from '@sterio/shared';

import { getDb } from '../db/index.js';
import { describeDesktop, type DesktopBridge } from '../desktop/bridge.js';
import { writePrintFile } from '../desktop/print-files.js';
import { AppError } from '../errors.js';
import { generateLabelsPdf } from '../pdf/labels.js';
import { generateReportPdf } from '../pdf/report.js';
import { generateTraceabilityDossierPdf } from '../pdf/traceability-dossier.js';
import { assertNotRestoring } from '../services/restore-lock.js';
import { requireUserId } from '../user-context.js';

type PrintDocument = 'labels' | 'report' | 'dossier';

function isPrintDocument(value: unknown): value is PrintDocument {
  return value === 'labels' || value === 'report' || value === 'dossier';
}

/**
 * Corps attendu : un document connu et un identifiant entier strictement positif.
 * Le client ne choisit pas le chemin du fichier.
 */
function readPrintRequest(body: unknown): { document: PrintDocument; id: number } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(
      'La demande d’impression est incomplète.',
      400,
      'VALIDATION_ERROR',
    );
  }
  const document = 'document' in body ? body.document : undefined;
  const id = 'id' in body ? body.id : undefined;
  if (!isPrintDocument(document)) {
    throw new AppError(
      'Le document à imprimer n’est pas reconnu.',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
    throw new AppError(
      'L’identifiant du document à imprimer doit être un entier supérieur à zéro.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return { document, id };
}

function isFolderTarget(value: unknown): value is DesktopFolderTarget {
  return value === 'data' || value === 'logs';
}

/**
 * Enregistre les routes du poste.
 * Le cabinet local est exigé comme sur les autres routes `/api/*`.
 */
export async function desktopRoutes(
  app: FastifyInstance,
  bridge: DesktopBridge,
): Promise<void> {
  app.get('/api/desktop/about', async (request) => {
    requireUserId(request);
    return describeDesktop(bridge);
  });

  app.post('/api/desktop/open', async (request) => {
    requireUserId(request);
    const body = request.body;
    const target =
      body && typeof body === 'object' && 'target' in body
        ? (body as { target?: unknown }).target
        : undefined;
    if (!isFolderTarget(target)) {
      throw new AppError(
        'Le dossier demandé n’est pas reconnu.',
        400,
        'VALIDATION_ERROR',
      );
    }
    // Chemin interne. Le pont le traduit pour l’Explorateur s’il le faut.
    const directory = target === 'data' ? bridge.getDataDir() : bridge.getLogsDir();
    return bridge.openDirectory(directory);
  });

  app.get('/api/desktop/update', async (request) => {
    requireUserId(request);
    return bridge.getUpdateStatus();
  });

  app.post('/api/desktop/update/check', async (request) => {
    requireUserId(request);
    return bridge.checkForUpdate({ manual: true });
  });

  /**
   * Prépare un PDF et le fait ouvrir par le lecteur du poste.
   * Dans le navigateur, le pont ne sait pas ouvrir un fichier : on
   * répond sans écrire, et le client propose l’enregistrement.
   * La route lit les cycles, donc elle refuse pendant une restauration.
   */
  app.post('/api/desktop/print', async (request) => {
    const userId = requireUserId(request);
    const { document, id } = readPrintRequest(request.body);
    if (!bridge.canOpenPrintedFiles()) {
      return { opened: false };
    }

    assertNotRestoring(userId);
    const db = getDb();
    const generated =
      document === 'labels'
        ? await generateLabelsPdf(db, userId, id)
        : document === 'report'
          ? await generateReportPdf(db, userId, id)
          : await generateTraceabilityDossierPdf(db, userId, id);
    const written = writePrintFile(bridge.getDataDir(), generated.filename, generated.bytes);
    const opened = await bridge.openPrintedFile(written);
    if (!opened.ok) {
      console.error(
        `[sterio] Impression impossible : ${opened.message ?? 'lecteur indisponible'}`,
      );
      throw new AppError('Impression impossible.', 500, 'PRINT_FAILED');
    }
    return { opened: true };
  });
}
