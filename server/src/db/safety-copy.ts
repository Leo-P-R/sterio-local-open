/**
 * Copie brute de `pgdata/` avant un changement de version d’application (R11).
 *
 * La base n’est pas encore ouverte : `fs.cp` lit le dossier, il n’y écrit pas.
 * Cette copie protège une mise à jour de Stério, pas un changement de version
 * de PGlite — dans ce cas l’ouverture a déjà été refusée, et cette fonction
 * n’est pas appelée. `VERSION.json` n’est pas modifié.
 *
 * Deux copies au plus, listées dans `config.json` (`safetyCopies`). On ne
 * supprime que les dossiers qui correspondent aux copies retirées de cette
 * liste, jamais `pgdata/`.
 */

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  readWorkstationDocument,
  updateWorkstationDocument,
  type WorkstationDocument,
} from '../desktop/workstation-file.js';

interface SafetyCopyRecord {
  version: string;
  folder: string;
  copiedAt: string;
}

const VERSION_FOLDER = /^[A-Za-z0-9._+-]+$/;

function randomToken(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = randomBytes(length);
  let token = '';
  for (const byte of bytes) {
    token += alphabet[byte % alphabet.length]!;
  }
  return token;
}

/**
 * Nom de dossier sûr. Tout caractère hors alphabet est remplacé, et `.` / `..`
 * ne peuvent pas servir de chemin.
 */
export function sanitizeVersionFolderName(version: string): string {
  const cleaned = version.replace(/[^A-Za-z0-9._+-]/g, '_');
  if (!VERSION_FOLDER.test(cleaned) || cleaned === '.' || cleaned === '..') {
    return '_';
  }
  return cleaned;
}

function refuseToOpen(cause: unknown): Error {
  const error = new Error(
    'La copie de sécurité avant mise à jour a échoué. Stério n’ouvrira pas la base. Aucune donnée n’a été modifiée.',
  );
  error.cause = cause;
  return error;
}

/** Champ `app` de VERSION.json, sans réécrire le fichier. */
function readVersionJsonApp(dataDir: string): string | null {
  try {
    const raw = fs.readFileSync(path.join(dataDir, 'VERSION.json'), 'utf8');
    const parsed = JSON.parse(raw) as { app?: unknown };
    if (typeof parsed.app === 'string' && parsed.app.trim() !== '') {
      return parsed.app;
    }
  } catch {
    return null;
  }
  return null;
}

function previousAppVersion(dataDir: string, document: WorkstationDocument): string {
  const launched = document.launchedAppVersion;
  if (typeof launched === 'string' && launched.trim() !== '') {
    return launched;
  }
  return readVersionJsonApp(dataDir) ?? '';
}

function readSafetyCopies(document: WorkstationDocument): SafetyCopyRecord[] {
  if (!Array.isArray(document.safetyCopies)) {
    return [];
  }
  const copies: SafetyCopyRecord[] = [];
  for (const item of document.safetyCopies) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.version !== 'string' || typeof record.folder !== 'string') {
      continue;
    }
    if (!VERSION_FOLDER.test(record.folder) || record.folder === '.' || record.folder === '..') {
      continue;
    }
    copies.push({
      version: record.version,
      folder: record.folder,
      copiedAt: typeof record.copiedAt === 'string' ? record.copiedAt : '',
    });
  }
  return copies;
}

function isInside(rootReal: string, candidateReal: string): boolean {
  const relative = path.relative(rootReal, candidateReal);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Supprime uniquement les dossiers des copies retirées de la liste.
 * Un lien, un fichier, ou un chemin qui sort de `avant-mise-a-jour/` est ignoré.
 */
function deleteRetiredCopies(
  dataDir: string,
  removed: readonly SafetyCopyRecord[],
  keptFolders: ReadonlySet<string>,
): void {
  let rootReal: string;
  try {
    rootReal = requireSafetyRoot(dataDir).rootReal;
  } catch {
    return;
  }

  let pgdataReal: string | null = null;
  try {
    pgdataReal = fs.realpathSync(path.join(dataDir, 'pgdata'));
  } catch {
    pgdataReal = null;
  }

  for (const copy of removed) {
    if (keptFolders.has(copy.folder)) {
      continue;
    }
    const full = path.join(dataDir, 'avant-mise-a-jour', copy.folder);
    if (path.basename(full) !== copy.folder) {
      continue;
    }
    try {
      removeContainedDirectory(rootReal, full, pgdataReal);
    } catch (error) {
      console.error('[sterio] Ancienne copie de mise à jour non supprimée :', error);
    }
  }
}

/**
 * Supprime un dossier seulement s’il est un vrai dossier, contenu dans
 * `rootReal`, et distinct de `pgdata/`. Un lien n’est pas suivi.
 */
function removeContainedDirectory(
  rootReal: string,
  full: string,
  pgdataReal: string | null,
): void {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(full);
  } catch {
    return;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    return;
  }
  let real: string;
  try {
    real = fs.realpathSync(full);
  } catch {
    return;
  }
  if (!isInside(rootReal, real)) {
    return;
  }
  if (pgdataReal && (real === pgdataReal || real.startsWith(pgdataReal + path.sep))) {
    return;
  }
  fs.rmSync(full, { recursive: true, force: false });
}

/**
 * `avant-mise-a-jour/` doit être un vrai dossier du dossier de données.
 * Un lien vers ailleurs ferait écrire, puis supprimer, hors du poste.
 */
function requireSafetyRoot(dataDir: string): { root: string; rootReal: string } {
  const dataReal = fs.realpathSync(dataDir);
  const root = path.join(dataDir, 'avant-mise-a-jour');
  try {
    const stat = fs.lstatSync(root);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error('Le dossier des copies avant mise à jour n’est pas un dossier.');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  fs.mkdirSync(root, { recursive: true });
  const created = fs.lstatSync(root);
  if (!created.isDirectory() || created.isSymbolicLink()) {
    throw new Error('Le dossier des copies avant mise à jour n’est pas un dossier.');
  }
  const rootReal = fs.realpathSync(root);
  if (!isInside(dataReal, rootReal)) {
    throw new Error('Le dossier des copies avant mise à jour sort du dossier de données.');
  }
  return { root, rootReal };
}

function replaceDirectory(
  tempPath: string,
  finalPath: string,
  rootReal: string,
  pgdataReal: string | null,
): void {
  let existing: fs.Stats | null = null;
  try {
    existing = fs.lstatSync(finalPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  if (!existing) {
    fs.renameSync(tempPath, finalPath);
    return;
  }
  if (!existing.isDirectory() || existing.isSymbolicLink()) {
    throw new Error('Le dossier de copie existe déjà mais n’est pas un dossier.');
  }
  const finalReal = fs.realpathSync(finalPath);
  if (!isInside(rootReal, finalReal)) {
    throw new Error('Le dossier de copie sort du dossier des copies.');
  }
  if (pgdataReal && (finalReal === pgdataReal || finalReal.startsWith(pgdataReal + path.sep))) {
    throw new Error('La copie ne peut pas remplacer la base.');
  }

  const aside = `${finalPath}.ancien-${randomToken(8)}`;
  fs.renameSync(finalPath, aside);
  try {
    fs.renameSync(tempPath, finalPath);
  } catch (error) {
    try {
      fs.renameSync(aside, finalPath);
    } catch {
      // L’ancienne copie n’a pas pu reprendre sa place.
    }
    throw error;
  }
  removeContainedDirectory(rootReal, aside, pgdataReal);
}

/**
 * Copie `pgdata/` pendant qu’aucune instance PGlite ne le détient,
 * puis note la version lancée. Deux copies les plus récentes sont gardées.
 */
function copyClosedDatabase(
  dataDir: string,
  pgdata: string,
  previousVersion: string,
  appVersion: string,
): void {
  const { root, rootReal } = requireSafetyRoot(dataDir);
  const folder = sanitizeVersionFolderName(previousVersion);
  const finalPath = path.join(root, folder);
  const tempPath = path.join(root, `.copie-${randomToken(12)}`);
  let pgdataReal: string | null = null;
  try {
    pgdataReal = fs.realpathSync(pgdata);
  } catch {
    pgdataReal = null;
  }

  try {
    // Lecture seule de la source : la destination est un autre dossier.
    fs.cpSync(pgdata, tempPath, { recursive: true, verbatimSymlinks: true });
    replaceDirectory(tempPath, finalPath, rootReal, pgdataReal);
  } catch (error) {
    removeContainedDirectory(rootReal, tempPath, pgdataReal);
    throw error;
  }

  const copiedAt = new Date().toISOString();
  let removed: SafetyCopyRecord[] = [];
  updateWorkstationDocument(dataDir, (current) => {
    const withoutSameFolder = readSafetyCopies(current).filter((copy) => copy.folder !== folder);
    const next = [...withoutSameFolder, { version: previousVersion, folder, copiedAt }];
    next.sort((a, b) => a.copiedAt.localeCompare(b.copiedAt));
    const kept = next.slice(-2);
    removed = next.slice(0, Math.max(0, next.length - 2));
    return {
      ...current,
      launchedAppVersion: appVersion,
      safetyCopies: kept,
    };
  });

  const keptFolders = new Set(
    readSafetyCopies(readWorkstationDocument(dataDir)).map((copy) => copy.folder),
  );
  deleteRetiredCopies(dataDir, removed, keptFolders);
}

/**
 * Avant d’instancier PGlite.
 * Pas de `pgdata/` : on retient seulement la version, sans copie.
 * Même version que le lancement précédent : on n’écrit pas la base.
 * Version différente : copie, puis seulement alors la version est mise à jour.
 */
export function ensureAppVersionSafetyCopy(dataDir: string, appVersion: string): void {
  const pgdata = path.join(dataDir, 'pgdata');
  if (!fs.existsSync(pgdata)) {
    updateWorkstationDocument(dataDir, (current) => ({
      ...current,
      launchedAppVersion: appVersion,
    }));
    return;
  }

  const previous = previousAppVersion(dataDir, readWorkstationDocument(dataDir));
  if (previous === appVersion) {
    return;
  }

  try {
    copyClosedDatabase(dataDir, pgdata, previous, appVersion);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('n’ouvrira pas')) {
      throw error;
    }
    throw refuseToOpen(error);
  }
}
