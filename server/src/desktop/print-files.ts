/**
 * PDF d’impression posés sur le disque du poste.
 *
 * Le serveur écrit dans `<données>/impressions/`, puis le pont ouvre le
 * fichier. Ce module ne connaît pas Electron : il ne fait que nommer,
 * écrire et retirer des fichiers.
 *
 * Le nettoyage ne retire que des PDF réguliers, directement dans ce
 * dossier, plus vieux que 24 heures. Rien d’autre : pas un sous-dossier,
 * pas un lien, pas un texte, pas un PDF rangé ailleurs. Un lecteur
 * Windows peut garder le fichier ouvert ; l’échec de suppression est
 * alors ignoré, et le prochain démarrage réessaie.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Au-delà de cet âge, un PDF d’impression peut être retiré. */
export const PRINT_FILE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Un fichier encore ouvert par le lecteur refuse souvent la suppression.
 * Il a aussi pu disparaître entre le listage et l’effacement.
 */
const IGNORABLE_UNLINK_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOENT']);

/**
 * Nom d’un seul segment, terminé par `.pdf`.
 * `..` ou un séparateur feraient sortir du dossier : le nettoyage ne
 * doit pas pouvoir suivre un tel nom.
 */
function isPrintPdfName(entryName: string): boolean {
  if (entryName.length === 0 || entryName === '.' || entryName === '..') {
    return false;
  }
  if (
    entryName.includes('..') ||
    entryName.includes('/') ||
    entryName.includes('\\') ||
    entryName.includes('\0')
  ) {
    return false;
  }
  return entryName.toLowerCase().endsWith('.pdf');
}

/**
 * Vrai pour un PDF du dossier des impressions, plus vieux que 24 heures.
 * L’âge égal à 24 heures est conservé : on ne retire que le strictement plus ancien.
 */
export function isExpiredPrintPdf(entryName: string, ageMs: number): boolean {
  return isPrintPdfName(entryName) && ageMs > PRINT_FILE_MAX_AGE_MS;
}

function errnoCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function assertPrintPdfName(filename: string): void {
  if (!isPrintPdfName(filename)) {
    throw new Error('Le fichier d’impression doit être un PDF, sans dossier dans le nom.');
  }
}

/** Dossier des impressions, normalisé. Il n’est pas créé ici. */
function impressionsDirectory(dataDir: string): string {
  return path.resolve(dataDir, 'impressions');
}

/**
 * Le temporaire finit par `.pdf` et tient dans le même dossier : un reste
 * de plus de 24 heures est retiré par le même nettoyage que les impressions.
 */
function temporaryPdfName(): string {
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `en-cours-${token}.pdf`;
}

/** Vrai dès qu’une entrée occupe le nom, lien ou dossier compris. */
function nameTaken(directory: string, filename: string): boolean {
  try {
    fs.lstatSync(path.join(directory, filename));
    return true;
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/**
 * Le lecteur Windows peut verrouiller le PDF déjà ouvert. On choisit alors
 * un autre nom plutôt que de remplacer le fichier, ce qui échouerait.
 */
function availableName(directory: string, filename: string): string {
  const extension = filename.slice(-4);
  const stem = filename.slice(0, -4);
  for (let index = 1; index < 10_000; index += 1) {
    const candidate = index === 1 ? filename : `${stem}-${index}${extension}`;
    if (!isPrintPdfName(candidate)) {
      throw new Error('Le fichier d’impression doit rester dans le dossier des impressions.');
    }
    if (!nameTaken(directory, candidate)) {
      return candidate;
    }
  }
  throw new Error('Trop de fichiers d’impression portent déjà ce nom.');
}

/** Le chemin calculé doit rester un fichier de `impressions/`, pas un parent. */
function assertStaysInside(directory: string, filePath: string): void {
  const relative = path.relative(directory, filePath);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Le fichier d’impression doit rester dans le dossier des impressions.');
  }
}

/**
 * Écrit le PDF de façon atomique dans `<dataDir>/impressions/`.
 * Le nom doit être un simple fichier `.pdf`. Retourne le chemin absolu
 * réellement écrit, qui peut porter un suffixe si le nom était pris.
 */
export function writePrintFile(dataDir: string, filename: string, bytes: Uint8Array): string {
  assertPrintPdfName(filename);
  const directory = impressionsDirectory(dataDir);
  fs.mkdirSync(directory, { recursive: true });
  const destination = path.resolve(directory, availableName(directory, filename));
  assertStaysInside(directory, destination);

  const temporary = path.resolve(directory, temporaryPdfName());
  assertStaysInside(directory, temporary);
  try {
    // Même dossier que la cible : le renommage ne change pas de système de fichiers.
    fs.writeFileSync(temporary, bytes, { flag: 'wx' });
    fs.renameSync(temporary, destination);
  } catch (error) {
    try {
      fs.unlinkSync(temporary);
    } catch {
      // S’il reste, son nom finit par .pdf : le prochain nettoyage le retirera.
    }
    throw error;
  }
  return destination;
}

/**
 * Retire les PDF trop anciens de `<dataDir>/impressions/`.
 * Si le dossier n’existe pas, ne rien faire et ne pas le créer : le premier
 * lancement n’a encore rien imprimé.
 */
export function cleanupExpiredPrintFiles(dataDir: string, nowMs: number = Date.now()): void {
  const directory = impressionsDirectory(dataDir);
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') {
      return;
    }
    throw error;
  }

  for (const entry of entries) {
    // `isFile` écarte les dossiers et les liens : on ne les suit pas.
    if (!entry.isFile()) {
      continue;
    }
    const fullPath = path.join(directory, entry.name);
    let info: fs.Stats;
    try {
      info = fs.lstatSync(fullPath);
    } catch (error) {
      if (errnoCode(error) === 'ENOENT') {
        continue;
      }
      throw error;
    }
    if (!info.isFile()) {
      continue;
    }
    if (!isExpiredPrintPdf(entry.name, nowMs - info.mtimeMs)) {
      continue;
    }
    try {
      fs.unlinkSync(fullPath);
    } catch (error) {
      const code = errnoCode(error);
      if (code !== undefined && IGNORABLE_UNLINK_CODES.has(code)) {
        continue;
      }
      throw error;
    }
  }
}
