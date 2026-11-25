/**
 * Construction de l'application Fastify locale.
 *
 * `buildApp()` sans argument reste utilisable par les tests (`inject`).
 * Le serveur n'écoute que plus tard, sur 127.0.0.1. Ici :
 * - pas de proxy de confiance (l'hôte est celui de la requête) ;
 * - pas de partage d'origine, pas de cookie ;
 * - multipart conservé (limites partagées) ;
 * - hôte limité à la machine, origine des mutations limitée à ce serveur
 *   ou aux origines explicites (Vite en développement) ;
 * - le cabinet local est posé sur chaque route `/api/*` ;
 * - le verrou de restauration bloque le métier, pas l'import ni la santé.
 */

import Fastify, { type FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';

import {
  MAX_ATTACHMENT_FILES_PER_REQUEST,
  MAX_IMPORT_ARCHIVE_SIZE_BYTES,
} from '@sterio/shared';

import './user-context.js';
import { getDb } from './db/index.js';
import { ensureLocalUser } from './db/users.js';
import { AppError, errorHandler, notFoundHandler } from './errors.js';
import { applySecurityHeaders } from './security-headers.js';
import { assertNotRestoring } from './services/restore-lock.js';
import { createNeutralDesktopBridge, type DesktopBridge } from './desktop/bridge.js';
import { cycleRoutes } from './routes/cycles.js';
import { backupRoutes } from './routes/backup.js';
import { desktopRoutes } from './routes/desktop.js';
import { deviceRoutes } from './routes/devices.js';
import { exportRoutes } from './routes/export.js';
import { healthRoutes } from './routes/health.js';
import { historyExportRoutes } from './routes/history-export.js';
import { importRoutes } from './routes/import.js';
import { operatorRoutes } from './routes/operators.js';
import { settingsRoutes } from './routes/settings.js';
import { sterilizerRoutes } from './routes/sterilizers.js';
import { sterilizedInstanceRoutes } from './routes/sterilized-instances.js';
import { statsRoutes } from './routes/stats.js';
import { traceabilityDossierRoutes } from './routes/traceability-dossiers.js';
import { createSpaNotFoundHandler, registerClientStatic } from './static.js';

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Options du serveur HTTP. Toutes facultatives pour les tests `inject`. */
export interface BuildAppOptions {
  /** Build du client. Absent ou null : l'API seule (Vite sert l'interface). */
  clientDistDir?: string | null;
  /** Origines supplémentaires admises sur les mutations (Vite en développement). */
  extraAllowedOrigins?: readonly string[];
  /**
   * Pont vers le poste. Absent : implémentation neutre (ouverture de
   * dossier refusée, version « 0.0.0 »). Les tests métier n'en ont pas besoin.
   */
  desktop?: DesktopBridge;
}

/** Hôte accepté : la machine locale, jamais un nom public. */
function isLocalHostname(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost';
}

/**
 * Origines autorisées pour une mutation.
 * Le port réel n'est connu qu'après `listen` (`server.address()`).
 * Tant que le serveur n'écoute pas (tests `inject`), seules les origines
 * explicites passent — et l'absence d'en-tête Origin reste acceptée.
 */
function isPermittedOrigin(
  app: FastifyInstance,
  origin: string,
  extraAllowedOrigins: readonly string[],
): boolean {
  if (extraAllowedOrigins.includes(origin)) {
    return true;
  }
  const address = app.server.address();
  if (address && typeof address === 'object') {
    const port = address.port;
    return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
  }
  return false;
}

function registerLocalGuards(
  app: FastifyInstance,
  extraAllowedOrigins: readonly string[],
): void {
  app.addHook('onRequest', async (request) => {
    if (!isLocalHostname(request.hostname)) {
      throw new AppError(
        'Cette application n’accepte que les requêtes de cet ordinateur.',
        403,
        'FORBIDDEN',
      );
    }
  });

  app.addHook('onRequest', async (request) => {
    if (!MUTATION_METHODS.has(request.method)) {
      return;
    }
    const originHeader = request.headers.origin;
    if (originHeader === undefined) {
      return;
    }
    const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
    if (origin === undefined || origin.length === 0) {
      return;
    }
    if (!isPermittedOrigin(app, origin, extraAllowedOrigins)) {
      throw new AppError('L’origine de cette requête n’est pas autorisée.', 403, 'FORBIDDEN');
    }
  });
}

/**
 * Crée l'application métier. Sans options : prête pour `inject` dans les tests.
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const extraAllowedOrigins = options.extraAllowedOrigins ?? [];
  const app = Fastify({
    logger: true,
    trustProxy: false,
  });

  await app.register(multipart, {
    limits: {
      fileSize: MAX_IMPORT_ARCHIVE_SIZE_BYTES,
      files: MAX_ATTACHMENT_FILES_PER_REQUEST,
    },
  });

  app.setErrorHandler(errorHandler);
  app.addHook('onSend', applySecurityHeaders);
  registerLocalGuards(app, extraAllowedOrigins);

  // Le cabinet est le plus petit id. Les services filtrent ensuite par user_id.
  app.addHook('onRequest', async (request) => {
    const pathOnly = request.url.split('?')[0] ?? '';
    if (!pathOnly.startsWith('/api/')) {
      return;
    }
    request.userId = await ensureLocalUser(getDb());
  });

  // Import, santé et poste restent joignables pendant une restauration.
  // Ouvrir le dossier des données ne doit pas attendre la fin d'un import.
  app.addHook('onRequest', async (request) => {
    const pathOnly = request.url.split('?')[0] ?? '';
    if (request.method === 'POST' && pathOnly === '/api/import') {
      return;
    }
    if (pathOnly === '/api/health' || pathOnly.startsWith('/api/desktop')) {
      return;
    }
    if (pathOnly.startsWith('/api/') && request.userId !== undefined) {
      assertNotRestoring(request.userId);
    }
  });

  const desktop =
    options.desktop ??
    createNeutralDesktopBridge({
      appVersion: '0.0.0',
      platform: process.platform,
      dataDir: '',
      logsDir: '',
    });

  await app.register(healthRoutes);
  // Appel direct : le pont n'est pas une option de plugin Fastify.
  await desktopRoutes(app, desktop);
  await backupRoutes(app, desktop);
  await app.register(deviceRoutes);
  await app.register(sterilizerRoutes);
  await app.register(operatorRoutes);
  await app.register(cycleRoutes);
  await app.register(sterilizedInstanceRoutes);
  await app.register(traceabilityDossierRoutes);
  await app.register(statsRoutes);
  await app.register(settingsRoutes);
  await app.register(exportRoutes);
  await app.register(historyExportRoutes);
  await importRoutes(app, desktop);

  if (options.clientDistDir) {
    await registerClientStatic(app, options.clientDistDir);
    app.setNotFoundHandler(createSpaNotFoundHandler());
  } else {
    app.setNotFoundHandler(notFoundHandler);
  }

  return app;
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Page affichée quand la base ne doit pas être ouverte. */
export function renderVersionMismatchHtml(message: string): string {
  const safe = escapeHtml(message);
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Stério ne peut pas ouvrir la base</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #F4F7F5; color: #172621;
      min-height: 100vh; display: flex; align-items: center; justify-content: center; margin: 0; padding: 1.5rem; }
    main { max-width: 36rem; }
    h1 { font-size: 1.4rem; margin: 0 0 0.75rem; }
    p { line-height: 1.5; }
  </style>
</head>
<body>
  <main>
    <h1>Stério ne peut pas ouvrir la base</h1>
    <p>${safe}</p>
  </main>
</body>
</html>`;
}

/**
 * Serveur réduit : la base n'est pas ouverte, les routes métier ne sont
 * pas montées. La santé répond 503, le reste des GET affiche l'explication.
 */
export async function buildVersionMismatchApp(message: string): Promise<FastifyInstance> {
  const app = Fastify({
    logger: true,
    trustProxy: false,
  });

  app.setErrorHandler(errorHandler);
  app.addHook('onSend', applySecurityHeaders);
  registerLocalGuards(app, []);

  app.get('/api/health', async (_request, reply) => {
    return reply.status(503).send({
      error: {
        code: 'PGLITE_VERSION_MISMATCH',
        message,
      },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    const pathOnly = request.url.split('?')[0] ?? '';
    if (pathOnly.startsWith('/api/')) {
      notFoundHandler(request, reply);
      return;
    }
    if (request.method === 'GET' || request.method === 'HEAD') {
      void reply.type('text/html; charset=utf-8').send(renderVersionMismatchHtml(message));
      return;
    }
    notFoundHandler(request, reply);
  });

  return app;
}
