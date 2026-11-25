/**
 * Routes du poste — `/api/desktop/*` (R2).
 *
 * L’interface n’a ni preload ni IPC. Version, système, dossiers,
 * ouverture du gestionnaire de fichiers et contrôle de mise à jour
 * passent par ici. Le pont est injecté par le démarrage (Electron ou
 * implémentation neutre). Le serveur ne contacte pas GitHub.
 *
 * Seuls deux dossiers peuvent être ouverts : les données et les journaux.
 * Le corps de la requête ne contient pas de chemin.
 */

import type { FastifyInstance } from 'fastify';
import type { DesktopFolderTarget } from '@sterio/shared';

import { describeDesktop, type DesktopBridge } from '../desktop/bridge.js';
import { AppError } from '../errors.js';
import { requireUserId } from '../user-context.js';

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
}
