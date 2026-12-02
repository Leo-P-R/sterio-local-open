/**
 * Lancement de l’application empaquetée et repérage du binaire.
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

const repoRoot = path.resolve(import.meta.dirname, '..');

/**
 * Binaire imposé par la CI macOS.
 * `STERIO_EXECUTABLE` est le chemin absolu de l’app dans le DMG monté.
 * S’il est absent, ou si le fichier n’existe pas, on retombe sur `release/`.
 */
function executableFromEnvironment(): string | null {
  const raw = process.env.STERIO_EXECUTABLE;
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }
  const candidate = path.resolve(raw.trim());
  try {
    if (!fs.statSync(candidate).isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  return candidate;
}

/** Binaire produit par electron-builder pour le système courant. */
export function findPackagedExecutable(): string {
  const fromEnv = executableFromEnvironment();
  if (fromEnv) {
    return fromEnv;
  }
  const release = path.join(repoRoot, 'release');
  const candidates = [
    path.join(release, 'linux-unpacked', 'sterio'),
    path.join(release, 'linux-unpacked', 'Sterio'),
    path.join(release, 'win-unpacked', 'Sterio.exe'),
    path.join(release, 'mac-universal', 'Sterio.app', 'Contents', 'MacOS', 'Sterio'),
    path.join(release, 'mac', 'Sterio.app', 'Contents', 'MacOS', 'Sterio'),
    path.join(release, 'mac-arm64', 'Sterio.app', 'Contents', 'MacOS', 'Sterio'),
    path.join(release, 'mac-x64', 'Sterio.app', 'Contents', 'MacOS', 'Sterio'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Application empaquetée introuvable dans ${release}. Lancez « npm run pack » avant les tests.`,
  );
}

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  dataDir: string;
  downloadDir: string;
  /** Frère de `dataDir` : survit à la suppression du dossier de données. */
  backupDir: string;
  /** Millisecondes entre le lancement et le retour de `firstWindow`. */
  windowMs: number;
  /** Requêtes vues par la page qui ne restent pas sur la machine. */
  externalRequests: string[];
}

/**
 * Dossier de sauvegarde du scénario, frère du dossier de données.
 * `removeLaunchDir` supprime le parent, donc les deux. Une relance qui
 * n’efface que `dataDir` retrouve les archives.
 */
export function backupDirectoryFor(dataDir: string): string {
  return path.join(path.dirname(dataDir), 'sauvegardes');
}

function prepareBackupDirectory(dataDir: string): string {
  const backupDir = backupDirectoryFor(dataDir);
  fs.mkdirSync(backupDir, { recursive: true });
  return backupDir;
}

/**
 * Démarre Stério sur un dossier de données temporaire.
 * `STERIO_DOWNLOAD_DIR` évite la boîte native « Enregistrer sous ».
 * `STERIO_PRINT_NO_OPEN` écrit le PDF d’impression sans lancer de lecteur.
 * `STERIO_BACKUP_DIR` évite d’écrire dans Documents : c’est le frère
 * `sauvegardes` du dossier de données.
 */
export async function launchSterio(existing?: {
  dataDir: string;
  downloadDir: string;
}): Promise<LaunchedApp> {
  const root = existing ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-e2e-'));
  const dataDir = existing?.dataDir ?? path.join(root as string, 'data');
  const downloadDir = existing?.downloadDir ?? path.join(root as string, 'telechargements');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(downloadDir, { recursive: true });
  const backupDir = prepareBackupDirectory(dataDir);
  const sessionDir = path.join(dataDir, '.electron-session');

  const externalRequests: string[] = [];
  const started = Date.now();
  const app = await electron.launch({
    executablePath: findPackagedExecutable(),
    args: [`--user-data-dir=${sessionDir}`],
    timeout: 120_000,
    env: {
      ...process.env,
      STERIO_DATA_DIR: dataDir,
      STERIO_DOWNLOAD_DIR: downloadDir,
      STERIO_PRINT_NO_OPEN: '1',
      STERIO_BACKUP_DIR: backupDir,
    },
  });

  const page = await app.firstWindow();
  page.on('request', (request) => {
    try {
      const url = new URL(request.url());
      const local =
        url.protocol === 'file:' ||
        url.protocol === 'data:' ||
        url.protocol === 'blob:' ||
        url.protocol === 'devtools:' ||
        url.hostname === '127.0.0.1' ||
        url.hostname === 'localhost' ||
        url.hostname === '::1';
      if (!local) {
        externalRequests.push(request.url());
      }
    } catch {
      externalRequests.push(request.url());
    }
  });

  return { app, page, dataDir, downloadDir, backupDir, externalRequests, windowMs: Date.now() - started };
}

/**
 * Tue le process et ses enfants. Sous Windows, `kill` laisse les
 * processus Chromium qui gardent le dossier de données ouvert.
 */
export function killProcessTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // Déjà arrêté.
    }
    return;
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Déjà arrêté.
  }
}

/**
 * Ferme l’application. Si l’arrêt propre dépasse quelques secondes,
 * le process et ses enfants sont tués : un test suivant ne doit pas
 * hériter du verrou ni d’un dossier encore ouvert.
 */
export async function closeSterio(app: ElectronApplication): Promise<void> {
  let child: ChildProcess;
  try {
    child = app.process();
  } catch {
    // Le process a déjà été tué : Playwright n’a plus de poignée.
    return;
  }
  const exited = new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
  });
  try {
    await Promise.race([
      app.close(),
      new Promise((resolve) => setTimeout(resolve, 8_000)),
    ]);
  } catch {
    // Fenêtre déjà fermée, ou arrêt brutal précédent.
  }
  if (child.pid !== undefined) {
    killProcessTree(child.pid);
  }
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5_000))]);
}

/**
 * Second lancement du même binaire, même dossier de données.
 * Le binaire vient de `findPackagedExecutable`, donc de `STERIO_EXECUTABLE`
 * quand la CI a monté le DMG.
 * Sur Linux, `--no-sandbox` est nécessaire sur les runners CI : le helper
 * SUID de Chromium n’y est pas utilisable. Playwright l’ajoute déjà au
 * premier process. Ça ne retire pas le sandbox du rendu.
 */
export function spawnSecondInstance(dataDir: string): ChildProcess {
  const sessionDir = path.join(dataDir, '.electron-session');
  const backupDir = prepareBackupDirectory(dataDir);
  const args = [`--user-data-dir=${sessionDir}`];
  if (process.platform === 'linux') {
    args.push('--no-sandbox');
  }
  const child = spawn(findPackagedExecutable(), args, {
    env: {
      ...process.env,
      STERIO_DATA_DIR: dataDir,
      STERIO_DOWNLOAD_DIR: path.join(dataDir, '..', 'telechargements'),
      STERIO_PRINT_NO_OPEN: '1',
      STERIO_BACKUP_DIR: backupDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

/** Lignes du journal réseau (requêtes hors machine). Fichier absent = aucune. */
export function readNetworkLog(dataDir: string): string {
  const file = path.join(dataDir, 'logs', 'reseau.log');
  if (!fs.existsSync(file)) {
    return '';
  }
  return fs.readFileSync(file, 'utf8').trim();
}

/**
 * Supprime le dossier temporaire. Sous Windows le profil Chromium peut
 * rester verrouillé un instant : on réessaie, puis on abandonne sans
 * faire échouer le scénario.
 */
export async function removeLaunchDir(dataDir: string): Promise<void> {
  const root = path.dirname(dataDir);
  let lastError: unknown;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'ENOTEMPTY') {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  console.warn(`[sterio-e2e] Dossier temporaire non supprimé : ${root}`, lastError);
}

export { repoRoot };
