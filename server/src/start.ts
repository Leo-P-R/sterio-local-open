/**
 * Démarrage du serveur local.
 *
 * Reçoit tous les chemins et la version. N'en calcule aucun.
 * En cas d'écart de version PGlite, Fastify démarre quand même pour
 * afficher l'explication, sans ouvrir ni modifier la base.
 *
 * L'arrêt attend une sauvegarde déjà commencée, ferme Fastify
 * (plus de requête en cours), puis PGlite.
 */

import path from 'node:path';

import type { FastifyInstance } from 'fastify';

import { buildApp, buildVersionMismatchApp } from './app.js';
import { startBackupScheduler, type BackupScheduler } from './services/backup.js';
import { createNeutralDesktopBridge, type DesktopBridge } from './desktop/bridge.js';
import { cleanupExpiredPrintFiles } from './desktop/print-files.js';
import {
  bindRunningDatabase,
  openPersistentDatabase,
  PgliteVersionMismatchError,
  unbindRunningDatabase,
  type PersistentDatabase,
} from './db/index.js';
import { ensureLocalUser } from './db/users.js';
import { configurePdfAssets } from './pdf/assets.js';
import { configureLocalStorage } from './storage/index.js';

/** Paramètres fournis par le point d'entrée (ou par un test). */
export interface StartSterioServerOptions {
  /** Racine : `pgdata/`, `files/`, `VERSION.json`. */
  dataDir: string;
  /** `null` : ne pas servir le client (Vite en développement). */
  clientDistDir: string | null;
  /** Dossier des migrations SQL. */
  migrationsDir: string;
  /** Polices et marque des PDF. */
  assetsDir: string;
  /** `0` : port libre choisi par le système. */
  port: number;
  /** Version lue dans le `package.json` de l'application. */
  appVersion: string;
  /** Origines supplémentaires (Vite). Absentes : seule l'origine du serveur. */
  extraAllowedOrigins?: readonly string[];
  /**
   * Pont vers le poste. Absent : implémentation neutre (mode navigateur).
   * L'application Electron en fournit une qui ouvre les dossiers.
   */
  desktop?: DesktopBridge;
}

/** URL locale et arrêt ordonné. */
export interface RunningSterioServer {
  url: string;
  close: () => Promise<void>;
}

function listeningUrl(app: FastifyInstance): string {
  const address = app.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Le serveur n’écoute pas sur un port TCP local.');
  }
  return `http://127.0.0.1:${address.port}`;
}

async function listenMismatch(message: string, port: number): Promise<RunningSterioServer> {
  const app = await buildVersionMismatchApp(message);
  await app.listen({ port, host: '127.0.0.1' });
  return {
    url: listeningUrl(app),
    close: async () => {
      await app.close();
    },
  };
}

/**
 * Ouvre la base si la version PGlite le permet, crée le cabinet local,
 * puis écoute uniquement sur 127.0.0.1.
 */
export async function startSterioServer(
  options: StartSterioServerOptions,
): Promise<RunningSterioServer> {
  // Les impressions de plus d’un jour sont retirées avant d’ouvrir la base.
  // Un dossier encore absent, au premier lancement, ne bloque pas le démarrage.
  cleanupExpiredPrintFiles(options.dataDir);

  let opened: PersistentDatabase | null = null;

  try {
    opened = await openPersistentDatabase({
      dataDir: options.dataDir,
      migrationsDir: options.migrationsDir,
      appVersion: options.appVersion,
    });

    configurePdfAssets(options.assetsDir);
    configureLocalStorage(path.join(options.dataDir, 'files'));
    const userId = await ensureLocalUser(opened.db);
    bindRunningDatabase(opened.db, opened.close);

    const desktop =
      options.desktop ??
      createNeutralDesktopBridge({
        appVersion: options.appVersion,
        platform: process.platform,
        dataDir: options.dataDir,
        logsDir: path.join(options.dataDir, 'logs'),
      });
    const app = await buildApp({
      clientDistDir: options.clientDistDir,
      extraAllowedOrigins: options.extraAllowedOrigins,
      desktop,
    });
    await app.listen({ port: options.port, host: '127.0.0.1' });

    // Après l’écoute : le premier passage est différé et n’empêche pas
    // de rendre l’URL. Pas de planificateur si la base n’a pas été ouverte.
    const backups: BackupScheduler = startBackupScheduler({
      dataDir: options.dataDir,
      userId,
      defaultDirectory: desktop.getDefaultBackupDirectory(),
    });

    const database = opened;
    return {
      url: listeningUrl(app),
      close: async () => {
        await backups.stop();
        await app.close();
        unbindRunningDatabase(database.db);
        await database.close();
      },
    };
  } catch (error) {
    if (error instanceof PgliteVersionMismatchError) {
      return listenMismatch(error.message, options.port);
    }
    if (opened) {
      unbindRunningDatabase(opened.db);
      await opened.close().catch(() => undefined);
    }
    throw error;
  }
}
