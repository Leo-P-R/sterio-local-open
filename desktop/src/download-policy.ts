/**
 * Destination d’un téléchargement.
 *
 * La boîte « Enregistrer sous » s’ouvre sur le dernier dossier utilisé,
 * ou sur Téléchargements. Les tests posent `STERIO_DOWNLOAD_DIR` : le
 * fichier est écrit là, sans boîte native (Playwright ne la pilote pas)
 * et sans lancer le lecteur PDF du système.
 */

import path from 'node:path';

/** Nom de fichier sans séparateur ni caractère interdit par Windows. */
export function safeDownloadFilename(name: string): string {
  const base = path.basename(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return base.length > 0 ? base : 'fichier';
}

export interface DownloadDestination {
  directory: string;
  defaultPath: string;
  /** `false` : enregistrer sans demander (dossier forcé par les tests). */
  interactive: boolean;
}

/**
 * Choisit le chemin proposé.
 * `forcedDirectory` vide est ignoré : on retombe sur le dossier mémorisé.
 */
export function downloadDestination(options: {
  filename: string;
  lastDirectory: string;
  forcedDirectory?: string;
}): DownloadDestination {
  const filename = safeDownloadFilename(options.filename);
  const forced = options.forcedDirectory?.trim();
  const directory = forced && forced.length > 0 ? path.resolve(forced) : options.lastDirectory;
  return {
    directory,
    defaultPath: path.join(directory, filename),
    interactive: !forced,
  };
}

/**
 * La boîte « Enregistrer sous » reste. Le fichier n’est plus ouvert ensuite :
 * l’impression a son propre geste.
 *
 * Les paramètres restent pour l’appel déjà en place.
 */
export function shouldOpenDownloadedFile(filePath: string, interactive: boolean): boolean {
  void filePath;
  void interactive;
  return false;
}

/**
 * Le PDF d’impression s’ouvre dans le lecteur, sauf quand le lancement
 * demande de ne pas le faire. Le fichier, lui, est écrit dans les deux cas.
 * Le pont Electron s’en sert : la décision se vérifie sans charger Electron.
 */
export function shouldOpenPrintedFile(skipOpen: boolean): boolean {
  return !skipOpen;
}
