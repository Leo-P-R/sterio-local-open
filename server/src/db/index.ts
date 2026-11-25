/**
 * Accès à la base PGlite de l'application locale.
 *
 * Le dossier des données et celui des migrations arrivent en paramètres.
 * Ce module ne lit pas l'environnement et ne calcule pas ces chemins :
 * seul le point d'entrée les résout, puis les transmet.
 *
 * Ouverture sur disque (démarrage, persistance, durabilité) :
 * 1. `VERSION.json` décide si `pgdata/` peut être ouvert ;
 * 2. si la version d’application change, `pgdata/` est copié base fermée ;
 * 3. PGlite est instancié sur ce dossier, durabilité stricte (un commit
 *    dont la promesse est revenue est bien sur le disque) ;
 * 4. les migrations Drizzle sont appliquées.
 *
 * Les tests unitaires n'empruntent pas ce chemin : ils ouvrent PGlite
 * en mémoire via `createTestDb`.
 */

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import { ensureAppVersionSafetyCopy } from './safety-copy.js';
import * as schema from './schema.js';

/**
 * URL de ce module. En ESM c’est `import.meta.url`. Le bundle CommonJS
 * de l’application Electron n’a pas `import.meta` : il a `__filename`.
 * `typeof` sur un nom absent vaut `"undefined"` sans lancer d’erreur.
 */
declare const __filename: string | undefined;

function currentModuleUrl(): string {
  if (typeof __filename === 'string' && __filename.length > 0) {
    return pathToFileURL(__filename).href;
  }
  return import.meta.url;
}

const require = createRequire(currentModuleUrl());

/** Instance Drizzle branchée sur PGlite (mémoire des tests, ou disque). */
export type SterioDb = PgliteDatabase<typeof schema>;

/**
 * La base a été créée par une autre version de PGlite, ou cette version
 * est inconnue. Rien n'a été écrit. Le serveur HTTP peut quand même
 * démarrer pour l'expliquer.
 */
export class PgliteVersionMismatchError extends Error {
  readonly code = 'PGLITE_VERSION_MISMATCH';

  constructor(message: string) {
    super(message);
    this.name = 'PgliteVersionMismatchError';
  }
}

/** Base sur disque et fermeture de PGlite (sans arrêter Fastify). */
export interface PersistentDatabase {
  db: SterioDb;
  close: () => Promise<void>;
}

/** Paramètres d'ouverture : tous fournis par l'appelant. */
export interface OpenPersistentDatabaseOptions {
  /** Racine des données : `VERSION.json` et `pgdata/`. */
  dataDir: string;
  /** Dossier des migrations Drizzle (contient `meta/_journal.json`). */
  migrationsDir: string;
  /** Version de l'application, écrite seulement à la création du fichier. */
  appVersion: string;
}

let dbInstance: SterioDb | null = null;
let activeClose: (() => Promise<void>) | null = null;

/**
 * Version de PGlite réellement installée.
 * Le `package.json` du paquet n'est pas exporté : on le lit à côté du
 * module résolu, pour suivre l'épingle sans la recopier en dur.
 */
export function readEmbeddedPgliteVersion(): string {
  const entry = require.resolve('@electric-sql/pglite');
  let directory = path.dirname(entry);
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(directory, 'package.json');
    if (fs.existsSync(candidate)) {
      const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
        name?: unknown;
        version?: unknown;
      };
      if (pkg.name === '@electric-sql/pglite' && typeof pkg.version === 'string' && pkg.version !== '') {
        return pkg.version;
      }
    }
    const parent = path.dirname(directory);
    if (parent === directory) {
      break;
    }
    directory = parent;
  }
  throw new Error('Version de PGlite introuvable dans le paquet installé.');
}

function versionFilePath(dataDir: string): string {
  return path.join(dataDir, 'VERSION.json');
}

function pgdataPath(dataDir: string): string {
  return path.join(dataDir, 'pgdata');
}

interface VersionDocument {
  pglite: string;
  app: string;
}

function parseVersionDocument(raw: string): VersionDocument | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const record = parsed as { pglite?: unknown; app?: unknown };
  if (typeof record.pglite !== 'string' || record.pglite.trim() === '') {
    return null;
  }
  return {
    pglite: record.pglite,
    app: typeof record.app === 'string' ? record.app : '',
  };
}

/**
 * Autorise l'ouverture de `pgdata/`, ou refuse sans rien écrire.
 *
 * - ni fichier ni `pgdata/` : écrit `VERSION.json` avec la version embarquée,
 *   puis l'appelant crée la base ;
 * - champ `pglite` identique à la version embarquée : n'écrit rien, même si
 *   le champ `app` a changé ;
 * - champ différent, fichier illisible ou invalide, ou `pgdata/` sans fichier :
 *   refuse. PGlite n'est pas instancié par cette fonction.
 */
export function assertCompatiblePgliteDataDir(dataDir: string, appVersion: string): void {
  const versionPath = versionFilePath(dataDir);
  const pgdata = pgdataPath(dataDir);
  const installed = readEmbeddedPgliteVersion();
  const versionExists = fs.existsSync(versionPath);
  const pgdataExists = fs.existsSync(pgdata);

  if (!versionExists && pgdataExists) {
    throw new PgliteVersionMismatchError(
      'Le dossier de la base est présent, mais le fichier VERSION.json est absent. ' +
        'Stério ne peut pas savoir quelle version de PGlite a créé ces données et ne les ouvrira pas. ' +
        'Aucune donnée n’a été modifiée.',
    );
  }

  if (!versionExists && !pgdataExists) {
    fs.mkdirSync(dataDir, { recursive: true });
    const body = JSON.stringify({ pglite: installed, app: appVersion }, null, 2) + '\n';
    const temporary = `${versionPath}.tmp`;
    fs.writeFileSync(temporary, body, 'utf8');
    fs.renameSync(temporary, versionPath);
    return;
  }

  let raw: string;
  try {
    raw = fs.readFileSync(versionPath, 'utf8');
  } catch {
    throw new PgliteVersionMismatchError(
      'Le fichier VERSION.json est illisible. Stério n’ouvrira pas la base. Aucune donnée n’a été modifiée.',
    );
  }

  const document = parseVersionDocument(raw);
  if (!document) {
    throw new PgliteVersionMismatchError(
      'Le fichier VERSION.json est invalide. Stério n’ouvrira pas la base. Aucune donnée n’a été modifiée.',
    );
  }

  if (document.pglite !== installed) {
    throw new PgliteVersionMismatchError(
      `La base a été créée par PGlite ${document.pglite}, alors que cette application embarque PGlite ${installed}. ` +
        'Stério ne l’ouvrira pas, pour ne pas risquer d’endommager les données. Aucune donnée n’a été modifiée.',
    );
  }
}

/**
 * Ouvre `dataDir/pgdata` comme le démarrage réel, puis applique les migrations.
 * À fermer explicitement. Ne pose pas le singleton des routes.
 */
export async function openPersistentDatabase(
  options: OpenPersistentDatabaseOptions,
): Promise<PersistentDatabase> {
  assertCompatiblePgliteDataDir(options.dataDir, options.appVersion);
  // Après le refus de version PGlite (R4) : si cette étape n’est pas
  // atteinte, aucune copie n’est écrite. La base est encore fermée.
  ensureAppVersionSafetyCopy(options.dataDir, options.appVersion);

  const client = new PGlite(pgdataPath(options.dataDir), {
    relaxedDurability: false,
  });

  try {
    await client.waitReady;
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: options.migrationsDir });
    return {
      db,
      close: async () => {
        await client.close();
      },
    };
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

/**
 * Branche la base du démarrage sur `getDb`.
 * La fermeture est retenue pour l'arrêt (Fastify d'abord, PGlite ensuite).
 */
export function bindRunningDatabase(db: SterioDb, close: () => Promise<void>): void {
  dbInstance = db;
  activeClose = close;
}

/** Oublie le singleton sans fermer PGlite. L'appelant ferme ensuite. */
export function unbindRunningDatabase(db: SterioDb): void {
  if (dbInstance === db) {
    dbInstance = null;
    activeClose = null;
  }
}

/** Retourne l'instance Drizzle courante (démarrage ou base de test montée). */
export function getDb(): SterioDb {
  if (!dbInstance) {
    throw new Error(
      'La base de données n’est pas initialisée. Appelez le démarrage du serveur.',
    );
  }
  return dbInstance;
}

/**
 * Ferme PGlite si le démarrage l'a lié, puis oublie le singleton.
 * Une base de test en mémoire n'est pas fermée : elle n'a pas de fermeture liée.
 */
export async function closeDatabase(): Promise<void> {
  const close = activeClose;
  activeClose = null;
  dbInstance = null;
  if (close) {
    await close();
  }
}

/**
 * Crochet conservé par le service d'import. Il n'est pas appelé : la
 * connexion reste ouverte pendant la restauration. S'il l'était, il
 * vérifierait seulement que la base est déjà là.
 */
export async function initDatabase(): Promise<void> {
  getDb();
}

/** Monte une base de test dans le singleton lu par les routes. */
export function mountTestDatabase(db: SterioDb): void {
  dbInstance = db;
  activeClose = null;
}

/** Retire la base de test du singleton, sans la fermer. */
export async function unmountTestDatabase(): Promise<void> {
  dbInstance = null;
  activeClose = null;
}
