/**
 * Emplacements du poste et des ressources embarquées.
 *
 * `userData` est forcé à `<appData>/Sterio` avant `ready` (R9). Les données
 * métier vivent dans `sterio-data/`, pas à côté du cache Chromium.
 * `STERIO_DATA_DIR` déplace tout le dossier de données (tests, dépannage) :
 * la session Electron suit, pour ne pas verrouiller le profil du cabinet.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Dossier de données et profil Electron qui va avec. */
export interface RuntimeLocations {
  /** Profil Chromium (`app.setPath('userData', …)`). */
  userData: string;
  /** `pgdata/`, `files/`, `logs/`, `config.json`, `VERSION.json`. */
  dataDir: string;
}

/**
 * Calcule les dossiers avant le démarrage d’Electron.
 * `appDataDir` est `app.getPath('appData')`.
 */
export function resolveRuntimeLocations(options: {
  envDataDir: string | undefined;
  appDataDir: string;
}): RuntimeLocations {
  const override = options.envDataDir?.trim();
  if (override) {
    const dataDir = path.resolve(override);
    return {
      dataDir,
      userData: path.join(dataDir, '.electron-session'),
    };
  }
  const userData = path.join(options.appDataDir, 'Sterio');
  return {
    userData,
    dataDir: path.join(userData, 'sterio-data'),
  };
}

/** Journaux du poste, sous le dossier de données. */
export function logsDir(dataDir: string): string {
  return path.join(dataDir, 'logs');
}

/** Build client, migrations et polices, selon que l’app est empaquetée ou non. */
export interface ResourcePaths {
  clientDistDir: string;
  migrationsDir: string;
  assetsDir: string;
}

/**
 * En développement, `bundleDir` est `desktop/pack` (le fichier regroupé).
 * Une fois empaquetée, Electron expose `process.resourcesPath`.
 */
export function resolveResourcePaths(options: {
  packaged: boolean;
  resourcesPath: string;
  bundleDir: string;
}): ResourcePaths {
  if (options.packaged) {
    return {
      clientDistDir: path.join(options.resourcesPath, 'client'),
      migrationsDir: path.join(options.resourcesPath, 'migrations'),
      assetsDir: path.join(options.resourcesPath, 'assets'),
    };
  }
  const repoRoot = path.resolve(options.bundleDir, '..', '..');
  return {
    clientDistDir: path.join(repoRoot, 'client', 'dist'),
    migrationsDir: path.join(repoRoot, 'server', 'src', 'db', 'migrations'),
    assetsDir: path.join(repoRoot, 'server', 'assets'),
  };
}

/** Version déclarée dans un `package.json`. */
export function readPackageVersion(raw: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Le fichier de version de l’application est illisible.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Le fichier de version de l’application est invalide.');
  }
  const version = (parsed as { version?: unknown }).version;
  if (typeof version !== 'string' || version.trim() === '') {
    throw new Error('La version de l’application est absente.');
  }
  return version;
}

/**
 * Vérifie que le dossier de données peut être créé et écrit.
 * Le fichier sonde est retiré tout de suite.
 */
export function assertDataDirWritable(dataDir: string): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const probe = path.join(dataDir, '.write-probe');
  try {
    fs.writeFileSync(probe, 'ok', { flag: 'w' });
  } finally {
    fs.rmSync(probe, { force: true });
  }
}
