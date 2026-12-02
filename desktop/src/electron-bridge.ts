/**
 * Pont Electron injecté dans le serveur (R2).
 *
 * Ouvre un dossier déjà choisi par la route (données, journaux ou
 * sauvegardes), un PDF d’impression, et affiche la boîte « choisir un
 * dossier ». Sur macOS, il vérifie aussi la version publiée. Le serveur
 * n’importe pas ce module : seul le process principal l’importe.
 */

import fs from 'node:fs';

import { BrowserWindow, dialog, shell } from 'electron';

import type { DesktopBridge } from '../../server/src/desktop/bridge.js';
import { shouldOpenPrintedFile } from './download-policy.js';
import { withVersionCheckTraffic } from './network-audit.js';
import { pathForExplorer, type StoreFolderContext } from './store-path.js';
import { createVersionCheckController } from './version-check.js';

/** Implémentation de bureau du pont. */
export function createElectronBridge(info: {
  appVersion: string;
  platform: NodeJS.Platform;
  dataDir: string;
  logsDir: string;
  /** Documents réel du système, ou dossier imposé au lancement. */
  defaultBackupDirectory: string;
  /** Absent hors du Store : les chemins visibles restent ceux du processus. */
  storeFolders?: StoreFolderContext;
  /**
   * Le PDF est quand même écrit. On ne lance pas le lecteur : un essai
   * du paquet n’a souvent aucun programme associé aux PDF.
   */
  skipOpenPrintedFiles?: boolean;
}): DesktopBridge {
  const storeFolders: StoreFolderContext = info.storeFolders ?? {
    windowsStore: false,
    roamingAppData: '',
    localAppData: '',
    execPath: '',
  };
  const visible = (directory: string): string => pathForExplorer(directory, storeFolders);
  // Hors macOS, le contrôleur ne touche ni au disque ni au réseau.
  // Le fetch est résolu au moment de l’appel, après l’installation de l’audit.
  const updates = createVersionCheckController({
    appVersion: info.appVersion,
    platform: info.platform,
    dataDir: info.dataDir,
    fetchImpl: (input, init) => globalThis.fetch(input, init),
    withTraffic: withVersionCheckTraffic,
  });

  return {
    getAppVersion: () => info.appVersion,
    getPlatform: () => info.platform,
    getDataDir: () => info.dataDir,
    getLogsDir: () => info.logsDir,
    getVisibleDataDir: () => visible(info.dataDir),
    getVisibleLogsDir: () => visible(info.logsDir),
    getDefaultBackupDirectory: () => info.defaultBackupDirectory,
    openDirectory: async (directory: string) => {
      // Le dossier du Store existe déjà via la redirection Windows.
      // Le créer ici, par son chemin réel, l’écrirait une seconde fois.
      if (visible(directory) === directory) {
        fs.mkdirSync(directory, { recursive: true });
      }
      const error = await shell.openPath(visible(directory));
      if (error) {
        return {
          ok: false,
          message: `Impossible d’ouvrir le dossier (${error}).`,
        };
      }
      return { ok: true };
    },
    // Vrai même quand le lecteur n’est pas lancé : la route écrit le fichier.
    canOpenPrintedFiles: () => true,
    openPrintedFile: async (absolutePath: string) => {
      if (!shouldOpenPrintedFile(info.skipOpenPrintedFiles === true)) {
        return { ok: true };
      }
      // Sous le paquet du Store, le lecteur n’a pas l’identité de l’application.
      // Il ne voit que le dossier réel, pas le chemin virtuel du processus.
      const explorerPath = pathForExplorer(absolutePath, storeFolders);
      const error = await shell.openPath(explorerPath);
      if (error) {
        return { ok: false, message: error };
      }
      return { ok: true };
    },
    pickBackupDirectory: async () => {
      const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      const options = {
        title: 'Dossier des sauvegardes',
        properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
      };
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, cancelled: true };
      }
      const directory = result.filePaths[0];
      if (!directory) {
        return { ok: false, cancelled: true };
      }
      return { ok: true, directory };
    },
    getUpdateStatus: () => updates.getStatus(),
    checkForUpdate: (options) => updates.checkForUpdate(options),
  };
}
