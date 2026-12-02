/**
 * Pont vers le poste (R2).
 *
 * Le serveur ne connaît pas Electron. L’application de bureau injecte une
 * implémentation qui ouvre les dossiers et demande un dossier de sauvegarde ;
 * le mode navigateur (`npm run dev`) en injecte une qui explique que ce geste
 * n’existe pas dans le navigateur.
 *
 * Les routes n’ouvrent que les dossiers connus (données, journaux, sauvegardes).
 * Le pont ne reçoit jamais un chemin choisi par le client HTTP.
 *
 * La vérification de version est aussi une capacité du pont : le serveur
 * ne contacte pas GitHub lui-même. Hors de l’application macOS, le pont
 * neutre répond `unsupported` sans aucun appel réseau.
 */

import os from 'node:os';
import path from 'node:path';

import {
  unsupportedUpdateStatus,
  type DesktopAbout,
  type DesktopUpdateStatus,
  type OpenDesktopFolderResult,
} from '@sterio/shared';

/**
 * Dépôt du code source, affiché dans À propos.
 * L’application ne télécharge pas ce dépôt : le lien est seulement ouvert
 * par le navigateur du poste. Depuis la 1.0.0, c’est le dépôt public.
 */
export const STERIO_SOURCE_URL = 'https://github.com/Leo-P-R/sterio-local-open';

/** Licence SPDX de l’application. */
export const STERIO_LICENSE = 'AGPL-3.0-only' as const;

/** Résultat du choix d’un dossier de sauvegarde par le poste. */
export interface PickBackupDirectoryResult {
  ok: boolean;
  /** L’utilisateur a fermé la boîte sans choisir. */
  cancelled?: boolean;
  /** Dossier choisi, quand `ok` est vrai. */
  directory?: string;
  /** Explication quand le choix n’est pas possible (navigateur). */
  message?: string;
}

/** Résultat de l’ouverture d’un PDF déjà écrit pour l’impression. */
export interface OpenPrintedFileResult {
  ok: boolean;
  /** Le poste ne sait pas ouvrir un fichier (navigateur). */
  unavailable?: boolean;
  message?: string;
}

/**
 * Capacités du poste fournies au serveur au démarrage.
 * Les getters relisent l’état courant (le dossier ne change pas en cours
 * d’exécution, mais l’implémentation reste libre).
 */
export interface DesktopBridge {
  getAppVersion(): string;
  getPlatform(): NodeJS.Platform;
  getDataDir(): string;
  getLogsDir(): string;
  /**
   * Chemin à afficher et à ouvrir dans l’explorateur de fichiers.
   * Identique à `getDataDir`, sauf sous le Microsoft Store : Windows
   * range alors les fichiers dans le dossier du paquet.
   */
  getVisibleDataDir(): string;
  /** Même distinction pour les journaux. */
  getVisibleLogsDir(): string;
  /** Dossier de sauvegarde quand `config.json` n’en impose pas. */
  getDefaultBackupDirectory(): string;
  openDirectory(directory: string): Promise<OpenDesktopFolderResult>;
  /**
   * Vrai dans l’application : le PDF est écrit puis ouvert.
   * Faux dans le navigateur : la route n’écrit rien, le client propose
   * l’enregistrement déjà en place.
   */
  canOpenPrintedFiles(): boolean;
  /**
   * Ouvre un PDF déjà écrit. Le chemin est celui du processus.
   * L’application le traduit pour l’Explorateur avant de lancer le lecteur :
   * sous le paquet du Store, le lecteur ne voit pas le chemin virtuel.
   */
  openPrintedFile(absolutePath: string): Promise<OpenPrintedFileResult>;
  /** Boîte système « choisir un dossier ». Jamais un chemin venu du client. */
  pickBackupDirectory(): Promise<PickBackupDirectoryResult>;
  /** Dernier résultat connu. Ne déclenche pas de lecture réseau. */
  getUpdateStatus(): DesktopUpdateStatus;
  /**
   * Relit la release publiée.
   * `manual` ignore le délai de 24 heures. Hors macOS, la promesse est
   * déjà résolue et aucun `fetch` n’est fait.
   */
  checkForUpdate(options: { manual: boolean }): Promise<DesktopUpdateStatus>;
}

/** Nom de système affiché dans À propos. */
export function platformLabel(platform: string): string {
  switch (platform) {
    case 'darwin':
      return 'macOS';
    case 'win32':
      return 'Windows';
    case 'linux':
      return 'Linux';
    default:
      return platform;
  }
}

/** À propos, à partir du pont. Même forme en navigateur et dans l’application. */
export function describeDesktop(bridge: DesktopBridge): DesktopAbout {
  return {
    appVersion: bridge.getAppVersion(),
    platform: bridge.getPlatform(),
    platformLabel: platformLabel(bridge.getPlatform()),
    dataDir: bridge.getVisibleDataDir(),
    logsDir: bridge.getVisibleLogsDir(),
    license: STERIO_LICENSE,
    sourceUrl: STERIO_SOURCE_URL,
  };
}

/**
 * Dossier par défaut hors du paquet : Documents/Sterio/Sauvegardes.
 * Sous Windows Store, Documents survit à la désinstallation du paquet.
 */
export function defaultBackupDirectory(): string {
  return path.join(os.homedir(), 'Documents', 'Sterio', 'Sauvegardes');
}

/**
 * Pont neutre : les informations sont vraies, l’ouverture d’un dossier
 * ou d’un fichier non. Utilisé par `npm run dev` et par les tests qui
 * ne passent pas de pont.
 */
export function createNeutralDesktopBridge(info: {
  appVersion: string;
  platform: NodeJS.Platform;
  dataDir: string;
  logsDir: string;
  /** Remplace Documents/Sterio/Sauvegardes (tests, variable d’environnement). */
  defaultBackupDirectory?: string;
}): DesktopBridge {
  const backupDirectory = info.defaultBackupDirectory ?? defaultBackupDirectory();
  return {
    getAppVersion: () => info.appVersion,
    getPlatform: () => info.platform,
    getDataDir: () => info.dataDir,
    getLogsDir: () => info.logsDir,
    getVisibleDataDir: () => info.dataDir,
    getVisibleLogsDir: () => info.logsDir,
    getDefaultBackupDirectory: () => backupDirectory,
    openDirectory: async () => ({
      ok: false,
      message:
        'L’ouverture d’un dossier est disponible dans l’application Stério, pas dans le navigateur.',
    }),
    canOpenPrintedFiles: () => false,
    openPrintedFile: async () => ({
      ok: false,
      unavailable: true,
      message:
        'L’ouverture d’un fichier est disponible dans l’application Stério, pas dans le navigateur.',
    }),
    pickBackupDirectory: async () => ({
      ok: false,
      message:
        'Le choix d’un dossier est disponible dans l’application Stério, pas dans le navigateur.',
    }),
    getUpdateStatus: () => unsupportedUpdateStatus(),
    checkForUpdate: () => Promise.resolve(unsupportedUpdateStatus()),
  };
}
