/**
 * Point d'entrée de développement et de lancement Node.
 *
 * Seul endroit qui résout les chemins (données, migrations, polices,
 * build client) et la version, puis les passe à `startSterioServer`.
 * L'écoute reste sur 127.0.0.1. Les arguments sont lus à la main.
 *
 * Emplacement de ce fichier :
 * - `server/src/index.ts` sous tsx ;
 * - `server/dist/index.js` sous node.
 * Le dossier du fichier est `ici`, le package server est `..`,
 * la racine du dépôt est `../..`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createNeutralDesktopBridge } from './desktop/bridge.js';
import { startSterioServer, type RunningSterioServer } from './start.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const repoRoot = path.resolve(serverRoot, '..');

interface CliOptions {
  dataDir?: string;
  port?: number;
  withClient: boolean;
}

function fail(message: string): never {
  console.error(`[sterio] ${message}`);
  process.exit(1);
}

/** Lit `--data-dir`, `--port` et `--with-client`. Refuse le reste. */
function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { withClient: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;

    if (arg === '--with-client') {
      options.withClient = true;
      continue;
    }

    const inline = arg.startsWith('--data-dir=')
      ? { name: '--data-dir', value: arg.slice('--data-dir='.length) }
      : arg.startsWith('--port=')
        ? { name: '--port', value: arg.slice('--port='.length) }
        : null;

    if (arg === '--data-dir' || arg === '--port' || inline) {
      const name = inline?.name ?? arg;
      const value = inline?.value ?? argv[index + 1];
      if (!inline) {
        index += 1;
      }
      if (value === undefined || value === '' || value.startsWith('--')) {
        fail(`Option ${name} : valeur manquante.`);
      }
      if (name === '--data-dir') {
        options.dataDir = value;
        continue;
      }
      const port = Number(value);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        fail(`Option --port : entier entre 0 et 65535 attendu, reçu « ${value} ».`);
      }
      options.port = port;
      continue;
    }

    fail(`Argument inconnu : ${arg}`);
  }

  return options;
}

/** Version déclarée à la racine du dépôt. */
function readAppVersion(): string {
  const raw = fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8');
  const parsed = JSON.parse(raw) as { version?: unknown };
  if (typeof parsed.version !== 'string' || parsed.version.trim() === '') {
    fail('Version d’application introuvable dans package.json.');
  }
  return parsed.version;
}

let running: RunningSterioServer | null = null;
let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[sterio] Arrêt (${signal})…`);
  try {
    if (running) {
      await running.close();
    }
  } catch (error) {
    console.error('[sterio] Erreur à l’arrêt :', error);
  }
  process.exit(0);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const withClient = args.withClient;

  const dataDir = args.dataDir ? path.resolve(args.dataDir) : path.join(repoRoot, 'data');
  const appVersion = readAppVersion();

  // Mode navigateur : pas d'ouverture de dossier. L'application Electron
  // fournit son propre pont à la place de ce point d'entrée.
  // Le dossier de sauvegarde se décide ici, jamais dans le service.
  const backupFromEnv = process.env.STERIO_BACKUP_DIR;
  const defaultBackupDirectory =
    typeof backupFromEnv === 'string' && backupFromEnv.trim() !== ''
      ? path.resolve(backupFromEnv.trim())
      : undefined;
  running = await startSterioServer({
    dataDir,
    clientDistDir: withClient ? path.join(repoRoot, 'client', 'dist') : null,
    migrationsDir: path.join(serverRoot, 'src', 'db', 'migrations'),
    assetsDir: path.join(serverRoot, 'assets'),
    port: args.port ?? 3001,
    appVersion,
    extraAllowedOrigins: withClient
      ? []
      : ['http://127.0.0.1:5173', 'http://localhost:5173'],
    desktop: createNeutralDesktopBridge({
      appVersion,
      platform: process.platform,
      dataDir,
      logsDir: path.join(dataDir, 'logs'),
      ...(defaultBackupDirectory ? { defaultBackupDirectory } : {}),
    }),
  });

  console.log(`[sterio] Disponible sur ${running.url}`);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

main().catch((error: unknown) => {
  console.error('[sterio] Échec du démarrage :', error);
  process.exit(1);
});
