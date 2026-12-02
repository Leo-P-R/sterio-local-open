/**
 * Process principal Stério.
 *
 * Démarre le serveur dans ce process (R1), ouvre une fenêtre sur son URL,
 * garde une seule instance (R5) et, à la fermeture, arrête le serveur puis
 * la base (R7). Un échec de démarrage affiche une page en français, jamais
 * une fenêtre blanche.
 *
 * `userData` est fixé avant `ready`. Les données passent par
 * `STERIO_DATA_DIR` quand la variable est posée (tests).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { app, BrowserWindow, Menu, screen, shell } from 'electron';

import type { DesktopBridge } from '../../server/src/desktop/bridge.js';
import { writePrintFile } from '../../server/src/desktop/print-files.js';
import { createElectronBridge } from './electron-bridge.js';
import { isWindowsStoreApp, pathForExplorer, type StoreFolderContext } from './store-path.js';
import { UPDATE_CHECK_INTERVAL_MS } from './version-check.js';
import { readWorkstationConfig, writeWorkstationConfig, type WorkstationConfig } from './config-file.js';
import { installDownloads } from './downloads.js';
import { appendBoundedLine, openLogFile, teeProcessOutput } from './log-file.js';
import { buildMenuTemplate } from './menu.js';
import { installChromiumAudit, installNodeOutboundAudit } from './network-audit.js';
import { renderErrorHtml, renderSplashHtml } from './pages.js';
import {
  assertDataDirWritable,
  logsDir as logsDirectoryOf,
  readPackageVersion,
  resolveResourcePaths,
  resolveRuntimeLocations,
} from './paths.js';
import { describeStartupError } from './startup-errors.js';
import { createShellWindow, type ShellWindow } from './window.js';
import { placeWindow, type Rect } from './window-bounds.js';
import { startSterioServer, type RunningSterioServer } from '../../server/src/start.js';

/**
 * Dossier du fichier regroupé. En CommonJS (application empaquetée) c’est
 * `__dirname`. Le contrôle de type ESM n’a pas cette variable : on retombe
 * alors sur `import.meta.url`.
 */
declare const __dirname: string | undefined;

const bundleDir =
  typeof __dirname === 'string' && __dirname.length > 0
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const locations = resolveRuntimeLocations({
  envDataDir: process.env.STERIO_DATA_DIR,
  appDataDir: app.getPath('appData'),
});

app.name = 'Sterio';
if (process.platform === 'win32') {
  app.setAppUserModelId('cloud.sterio.desktop');
}
app.setPath('userData', locations.userData);

const dataDir = locations.dataDir;
const logsDirectory = logsDirectoryOf(dataDir);

let running: RunningSterioServer | null = null;
/** Démarrage encore en cours : l’arrêt doit l’attendre avant de quitter. */
let starting: Promise<RunningSterioServer> | null = null;
let shellWindow: ShellWindow | null = null;
let serverOrigin = '';
let quitting = false;
let config: WorkstationConfig = {};
/** Contrôle macOS toutes les 24 heures. `unref` : la fenêtre, pas ce délai, garde le process. */
/** Prochain contrôle de version. `setTimeout`, pas un intervalle fixe : le délai part après la fin du contrôle précédent. */
let updateTimer: ReturnType<typeof setTimeout> | null = null;
/** Posé dès l’arrêt, pour qu’un contrôle encore en cours ne reprogramme pas le suivant. */
let stopVersionChecks = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.exit(0);
}

function focusWindow(): boolean {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) {
    return false;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
  return true;
}

app.on('second-instance', () => {
  focusWindow();
});

async function shutdown(): Promise<void> {
  stopVersionChecks = true;
  if (updateTimer) {
    clearTimeout(updateTimer);
    updateTimer = null;
  }
  if (quitting) {
    return;
  }
  quitting = true;
  try {
    // La base peut être ouverte alors que `running` n’est pas encore posé.
    const pending = starting;
    const current = pending ? await pending.catch(() => null) : running;
    starting = null;
    running = null;
    if (current) {
      await current.close();
    }
  } catch (error) {
    console.error('[sterio] Erreur à l’arrêt :', error);
  } finally {
    app.exit(0);
  }
}

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', (event) => {
  if (quitting) {
    return;
  }
  event.preventDefault();
  void shutdown();
});

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});

function recordExternal(url: string): void {
  appendBoundedLine(path.join(logsDirectory, 'reseau.log'), `${new Date().toISOString()} ${url}`);
  console.error(`[sterio] Requête hors de la machine : ${url}`);
}

function rememberDownloadDir(directory: string): void {
  config = { ...config, lastDownloadDir: directory };
  writeWorkstationConfig(dataDir, config);
}

function currentDownloadDir(): string {
  const saved = config.lastDownloadDir;
  if (saved && fs.existsSync(saved)) {
    return saved;
  }
  return app.getPath('downloads');
}

function installMenu(): void {
  const template = buildMenuTemplate({
    platform: process.platform,
    showHelp: () => {
      if (!shellWindow || serverOrigin === '') {
        return;
      }
      shellWindow.lockToOrigin(serverOrigin);
      void shellWindow.window.loadURL(`${serverOrigin}/aide`);
    },
    showAbout: () => {
      if (!shellWindow || serverOrigin === '') {
        return;
      }
      shellWindow.lockToOrigin(serverOrigin);
      void shellWindow.window.loadURL(`${serverOrigin}/parametres#a-propos`);
    },
    openDataDir: () => {
      void shell.openPath(pathForExplorer(dataDir, storeFolderContext()));
    },
    openLogsDir: () => {
      void shell.openPath(pathForExplorer(logsDirectory, storeFolderContext()));
    },
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function rememberWindow(): void {
  if (!shellWindow) {
    return;
  }
  const win = shellWindow.window;
  const bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
  config = {
    ...config,
    window: { ...bounds, maximized: win.isMaximized() },
  };
  try {
    writeWorkstationConfig(dataDir, config);
  } catch (error) {
    console.error('[sterio] Impossible d’enregistrer la fenêtre :', error);
  }
}

let saveTimer: NodeJS.Timeout | null = null;

function scheduleRememberWindow(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    rememberWindow();
  }, 400);
}

async function showFailure(message: string): Promise<void> {
  console.error(`[sterio] ${message}`);
  if (!shellWindow) {
    return;
  }
  shellWindow.lockToErrorPage();
  const htmlPath = path.join(os.tmpdir(), `sterio-erreur-${process.pid}.html`);
  fs.writeFileSync(htmlPath, renderErrorHtml(message), 'utf8');
  await shellWindow.window.loadFile(htmlPath);
}

/**
 * Dossier de sauvegarde par défaut.
 * `STERIO_BACKUP_DIR` est lu ici seulement : le service n’ouvre pas l’environnement.
 * Sinon, Documents réel du système (y compris un dossier redirigé).
 */
/**
 * Contexte du paquet Store. Hors Windows, la traduction ne change rien.
 * `LOCALAPPDATA` reste le nom du dossier, même si les écritures du
 * processus sont redirigées.
 */
function storeFolderContext(): StoreFolderContext {
  const localFromEnv = process.env.LOCALAPPDATA;
  return {
    windowsStore: isWindowsStoreApp({
      platform: process.platform,
      windowsStore: process.windowsStore === true,
      execPath: process.execPath,
    }),
    roamingAppData: app.getPath('appData'),
    localAppData: typeof localFromEnv === 'string' ? localFromEnv : '',
    execPath: process.execPath,
  };
}

function resolveDefaultBackupDirectory(): string {
  const fromEnv = process.env.STERIO_BACKUP_DIR;
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') {
    return path.resolve(fromEnv.trim());
  }
  return path.join(app.getPath('documents'), 'Sterio', 'Sauvegardes');
}

/**
 * Écrit un fichier témoin dans le dossier de sauvegarde.
 * Réservé au test d’installation du paquet Windows (`STERIO_BACKUP_PROBE`).
 * L’application distribuée ne pose pas cette variable.
 */
function writeBackupProbeIfRequested(): void {
  const flag = process.env.STERIO_BACKUP_PROBE;
  if (typeof flag !== 'string' || flag.trim() === '') {
    return;
  }
  const directory = resolveDefaultBackupDirectory();
  const file = path.join(directory, 'sterio-sonde-ci.txt');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(file, 'sonde', 'utf8');
  console.log(`[sterio] Sonde de sauvegarde : ${file}`);
}

/**
 * Écrit un petit PDF dans le dossier des impressions et tente de l’ouvrir.
 * La variable n’est posée que pour l’essai d’installation du paquet.
 * Un lecteur absent n’empêche pas le démarrage.
 */
function writePrintProbeIfRequested(bridge: DesktopBridge): void {
  const flag = process.env.STERIO_PRINT_PROBE;
  if (typeof flag !== 'string' || flag.trim() === '') {
    return;
  }
  try {
    // Quelques octets suffisent : le fichier doit commencer par %PDF.
    const written = writePrintFile(dataDir, 'sonde-impression.pdf', Buffer.from('%PDF-1.1\n'));
    console.log(`[sterio] Impression sonde : ${pathForExplorer(written, storeFolderContext())}`);
    void bridge.openPrintedFile(written).catch((error: unknown) => {
      console.error('[sterio] Ouverture de la sonde d’impression :', error);
    });
  } catch (error) {
    console.error('[sterio] Sonde d’impression impossible :', error);
  }
}

/**
 * Démarre la lecture de la release sans attendre.
 * L’ouverture de la fenêtre ne dépend pas de GitHub. Hors macOS, rien n’est lancé.
 */
function scheduleVersionChecks(bridge: DesktopBridge): void {
  if (process.platform !== 'darwin') {
    return;
  }
  // Le délai suivant part quand celui-ci est terminé. Un intervalle lancé
  // en même temps que le premier contrôle retomberait quelques secondes
  // trop tôt, et le garde de 24 heures ignorerait alors ce tour.
  const arm = (): void => {
    void bridge
      .checkForUpdate({ manual: false })
      .catch(() => {
        // Silence : hors ligne ou dépôt injoignable. Pas de ligne à l’écran.
      })
      .finally(() => {
        if (stopVersionChecks) {
          return;
        }
        updateTimer = setTimeout(arm, UPDATE_CHECK_INTERVAL_MS);
        updateTimer.unref();
      });
  };
  arm();
}

function appVersion(): string {
  if (app.isPackaged) {
    return app.getVersion();
  }
  const repoRoot = path.resolve(bundleDir, '..', '..');
  return readPackageVersion(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
}

function initialBounds(): Rect {
  const workArea = requireScreenWorkArea();
  return placeWindow(config.window, workArea);
}

function requireScreenWorkArea(): Rect {
  const saved = config.window;
  const display = saved
    ? screen.getDisplayMatching({
        x: saved.x,
        y: saved.y,
        width: saved.width,
        height: saved.height,
      })
    : screen.getPrimaryDisplay();
  return display.workArea;
}

async function openApplication(): Promise<void> {
  try {
    fs.mkdirSync(logsDirectory, { recursive: true });
    teeProcessOutput(openLogFile(logsDirectory));
  } catch (error) {
    console.error('[sterio] Journaux indisponibles :', error);
  }

  console.log(`[sterio] Dossier de données : ${dataDir}`);
  console.log(`[sterio] Dossier visible : ${pathForExplorer(dataDir, storeFolderContext())}`);
  // Le test d’installation du paquet Windows lit cette ligne : les
  // sauvegardes doivent rester dans Documents, hors du dossier du paquet.
  console.log(`[sterio] Dossier de sauvegarde : ${resolveDefaultBackupDirectory()}`);
  writeBackupProbeIfRequested();

  await app.whenReady();
  if (quitting) {
    return;
  }

  // Après le démarrage d’Electron, pour ne pas noter ses propres sockets.
  installNodeOutboundAudit(recordExternal);
  installChromiumAudit(recordExternal);
  config = readWorkstationConfig(dataDir);

  installDownloads({
    getWindow: () => shellWindow?.window ?? null,
    getLastDirectory: currentDownloadDir,
    rememberDirectory: rememberDownloadDir,
    forcedDirectory: process.env.STERIO_DOWNLOAD_DIR,
  });

  const iconPath = app.isPackaged
    ? undefined
    : path.join(bundleDir, '..', 'packaging', 'icon.png');

  shellWindow = createShellWindow({
    bounds: initialBounds(),
    iconPath: iconPath && fs.existsSync(iconPath) ? iconPath : undefined,
    logsDirectory: pathForExplorer(logsDirectory, storeFolderContext()),
  });
  shellWindow.window.on('resize', scheduleRememberWindow);
  shellWindow.window.on('move', scheduleRememberWindow);
  shellWindow.window.on('maximize', scheduleRememberWindow);
  shellWindow.window.on('unmaximize', scheduleRememberWindow);
  shellWindow.window.on('close', rememberWindow);

  const splashPath = path.join(os.tmpdir(), `sterio-demarrage-${process.pid}.html`);
  fs.writeFileSync(splashPath, renderSplashHtml(), 'utf8');
  await shellWindow.window.loadFile(splashPath);
  installMenu();
  if (config.window?.maximized) {
    shellWindow.window.maximize();
  }

  try {
    assertDataDirWritable(dataDir);
    fs.mkdirSync(logsDirectory, { recursive: true });

    const resources = resolveResourcePaths({
      packaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      bundleDir,
    });
    const version = appVersion();
    const bridge = createElectronBridge({
      appVersion: version,
      platform: process.platform,
      dataDir,
      logsDir: logsDirectory,
      defaultBackupDirectory: resolveDefaultBackupDirectory(),
      storeFolders: storeFolderContext(),
      skipOpenPrintedFiles: process.env.STERIO_PRINT_NO_OPEN === '1',
    });
    writePrintProbeIfRequested(bridge);
    // Après l’audit réseau, et sans await : loadURL ne doit pas attendre GitHub.
    scheduleVersionChecks(bridge);

    starting = startSterioServer({
      dataDir,
      clientDistDir: resources.clientDistDir,
      migrationsDir: resources.migrationsDir,
      assetsDir: resources.assetsDir,
      port: 0,
      appVersion: version,
      desktop: bridge,
    });
    try {
      running = await starting;
    } finally {
      starting = null;
    }

    if (quitting) {
      // L’arrêt attend la même promesse et ferme le serveur.
      return;
    }

    const healthUrl = new URL('/api/health', running.url);
    const healthResponse = await fetch(healthUrl, { signal: AbortSignal.timeout(30_000) });
    const health = (await healthResponse.json()) as {
      status?: unknown;
      error?: { message?: unknown };
    };
    if (health.status !== 'ok') {
      const message =
        typeof health.error?.message === 'string'
          ? health.error.message
          : 'Stério n’a pas pu ouvrir la base. Consultez les journaux. Aucune donnée n’a été modifiée.';
      const current = running;
      running = null;
      await current.close();
      await showFailure(message);
      return;
    }

    serverOrigin = new URL(running.url).origin;
    shellWindow.lockToOrigin(serverOrigin);
    console.log(`[sterio] Disponible sur ${running.url}`);
    await shellWindow.window.loadURL(running.url);
  } catch (error) {
    console.error('[sterio] Échec du démarrage :', error);
    if (running) {
      const current = running;
      running = null;
      await current.close().catch(() => undefined);
    }
    await showFailure(describeStartupError(error));
  }
}

void openApplication().catch(async (error: unknown) => {
  console.error('[sterio] Échec inattendu :', error);
  try {
    await app.whenReady();
    if (!shellWindow) {
      shellWindow = createShellWindow({
        bounds: { x: 80, y: 80, width: 1280, height: 800 },
        logsDirectory: pathForExplorer(logsDirectory, storeFolderContext()),
      });
    }
    await showFailure(describeStartupError(error));
  } catch {
    app.exit(1);
  }
});
