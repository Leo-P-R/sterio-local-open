/**
 * Service des fichiers statiques du client React.
 *
 * Le dossier du build est reçu en paramètre. En développement il est absent :
 * Vite sert le client. Quand il est fourni, les GET hors `/api` renvoient
 * le fichier demandé, ou `index.html` pour la navigation de l'application.
 */

import fs from 'node:fs';
import path from 'node:path';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';

/**
 * Enregistre le service statique. Les routes `/api/*` sont déjà en place
 * et restent prioritaires.
 */
export async function registerClientStatic(
  app: FastifyInstance,
  clientDistDir: string,
): Promise<void> {
  const indexPath = path.join(clientDistDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(
      `[sterio] Build client introuvable (${indexPath}). Compilez le client avant de démarrer avec --with-client.`,
    );
  }

  await app.register(fastifyStatic, {
    root: clientDistDir,
    serve: false,
  });

  app.addHook('onRequest', async (request, reply) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return;
    }
    const urlPath = request.url.split('?')[0] ?? '';
    if (urlPath.startsWith('/api')) {
      return;
    }

    const relative = urlPath === '/' || urlPath === '' ? 'index.html' : urlPath.replace(/^\//, '');
    const fullPath = path.join(clientDistDir, relative);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      return reply.sendFile(relative);
    }
  });

  app.log.info(`[sterio] Client statique : ${clientDistDir}`);
}

/**
 * 404 JSON pour l'API. Pour un GET de page, renvoie `index.html`
 * afin que le routeur du client prenne le relais.
 */
export function createSpaNotFoundHandler(): (
  request: FastifyRequest,
  reply: FastifyReply,
) => void {
  return (request, reply) => {
    const url = request.raw.url ?? '';
    const pathOnly = url.split('?')[0] ?? url;
    const isApi = pathOnly.startsWith('/api');
    const wantsHtml =
      request.method === 'GET' &&
      !isApi &&
      (request.headers.accept ?? '').includes('text/html');

    if (!isApi && request.method === 'GET' && (wantsHtml || !url.includes('.'))) {
      void reply.sendFile('index.html');
      return;
    }

    void reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: 'La ressource demandée est introuvable.',
      },
    });
  };
}
