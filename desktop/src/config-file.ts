/**
 * `config.json` — réglages du poste, hors base et hors ZIP (R3).
 *
 * La coquille n’écrit que la fenêtre et le dernier dossier de téléchargement.
 * L’écriture passe par le document partagé du serveur, pour ne pas effacer
 * les clés des sauvegardes (`backup`, `launchedAppVersion`, copies de mise
 * à jour) ni `updateCheck` (vérification de version), qu’elle ne gère pas.
 * `updateCheck` s’écrit avec `updateWorkstationDocument`, jamais ici.
 *
 * Un fichier absent ou illisible ne bloque pas le démarrage.
 */

import path from 'node:path';

import {
  readWorkstationDocument,
  updateWorkstationDocument,
  type WorkstationDocument,
} from '../../server/src/desktop/workstation-file.js';

import type { Rect } from './window-bounds.js';

export interface WindowConfig extends Rect {
  maximized?: boolean;
}

export interface WorkstationConfig {
  window?: WindowConfig;
  lastDownloadDir?: string;
}

/** Chemin du fichier dans le dossier de données. */
export function workstationConfigPath(dataDir: string): string {
  return path.join(dataDir, 'config.json');
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitize(record: WorkstationDocument): WorkstationConfig {
  const config: WorkstationConfig = {};
  const window = record.window;
  if (window && typeof window === 'object') {
    const candidate = window as Record<string, unknown>;
    if (
      isFiniteNumber(candidate.x) &&
      isFiniteNumber(candidate.y) &&
      isFiniteNumber(candidate.width) &&
      candidate.width >= 320 &&
      isFiniteNumber(candidate.height) &&
      candidate.height >= 240
    ) {
      config.window = {
        x: candidate.x,
        y: candidate.y,
        width: candidate.width,
        height: candidate.height,
        maximized: candidate.maximized === true,
      };
    }
  }
  if (typeof record.lastDownloadDir === 'string' && record.lastDownloadDir.trim() !== '') {
    config.lastDownloadDir = record.lastDownloadDir;
  }
  return config;
}

/** Lit le fichier. Tout échec donne une configuration vide. */
export function readWorkstationConfig(dataDir: string): WorkstationConfig {
  return sanitize(readWorkstationDocument(dataDir));
}

/**
 * Enregistre la fenêtre et le dernier dossier de téléchargement.
 * Les autres clés du document (sauvegardes, version déjà lancée) restent.
 */
export function writeWorkstationConfig(dataDir: string, config: WorkstationConfig): void {
  updateWorkstationDocument(dataDir, (current) => {
    const next: WorkstationDocument = { ...current };
    if (config.window) {
      next.window = {
        x: config.window.x,
        y: config.window.y,
        width: config.window.width,
        height: config.window.height,
        maximized: config.window.maximized === true,
      };
    } else {
      delete next.window;
    }
    if (typeof config.lastDownloadDir === 'string' && config.lastDownloadDir.trim() !== '') {
      next.lastDownloadDir = config.lastDownloadDir;
    } else {
      delete next.lastDownloadDir;
    }
    return next;
  });
}
