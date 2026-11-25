/**
 * `config.json` du poste — document partagé par la coquille et le serveur.
 *
 * Le fichier vit dans le dossier de données, hors de la base et hors du ZIP
 * (R3). Il peut contenir la fenêtre, le dernier dossier de téléchargement,
 * les sauvegardes automatiques, la version d’application déjà lancée et
 * le dernier contrôle de version macOS (`updateCheck`).
 * Une clé qu’un écrivain ne connaît pas doit rester en place.
 *
 * Lecture : un fichier absent ou illisible vaut un objet vide, pour ne pas
 * bloquer le démarrage. Écriture : verrou exclusif, puis remplacement
 * atomique (fichier temporaire, puis renommage).
 */

import fs from 'node:fs';
import path from 'node:path';

/** Document JSON libre. Les modules ne lisent que les clés qu’ils connaissent. */
export type WorkstationDocument = Record<string, unknown>;

/** Attente maximale pour obtenir le verrou (un autre processus écrit). */
const LOCK_WAIT_MS = 2_000;

/** Au-delà, le verrou est celui d’un processus mort : on le retire. */
const LOCK_STALE_MS = 10_000;

const LOCK_POLL_MS = 25;

/** Chemin du document dans le dossier de données. */
export function workstationConfigPath(dataDir: string): string {
  return path.join(dataDir, 'config.json');
}

function lockPath(dataDir: string): string {
  return path.join(dataDir, 'config.json.lock');
}

/**
 * Pause synchrone. Le verrou est pris par la coquille Electron, qui écrit
 * encore la fenêtre de façon synchrone : l’attente ne peut pas être une promesse.
 */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Lit le document. Toute erreur (absent, illisible, JSON cassé, tableau)
 * donne un objet vide : le poste démarre quand même.
 */
export function readWorkstationDocument(dataDir: string): WorkstationDocument {
  try {
    const raw = fs.readFileSync(workstationConfigPath(dataDir), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as WorkstationDocument;
  } catch {
    return {};
  }
}

function tryCreateLock(file: string, token: string): boolean {
  let fd: number;
  try {
    fd = fs.openSync(file, 'wx');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') {
      return false;
    }
    throw error;
  }

  let written = false;
  try {
    fs.writeFileSync(fd, token, 'utf8');
    written = true;
  } finally {
    fs.closeSync(fd);
    if (!written) {
      try {
        fs.unlinkSync(file);
      } catch {
        // Le verrou partiel ne doit pas rester si l’écriture du jeton a échoué.
      }
    }
  }
  return true;
}

/** Retire un verrou laissé par un plantage (âge supérieur à dix secondes). */
function removeStaleLock(file: string): void {
  try {
    const stat = fs.statSync(file);
    if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
      fs.unlinkSync(file);
    }
  } catch {
    // Le verrou a disparu entre la lecture et la suppression.
  }
}

/** Supprime le verrou seulement s’il porte encore notre jeton. */
function releaseOwnLock(file: string, token: string): void {
  try {
    const current = fs.readFileSync(file, 'utf8');
    if (current === token) {
      fs.unlinkSync(file);
    }
  } catch {
    // Déjà retiré, ou illisible : on ne supprime pas un verrou dont on n’est plus sûr.
  }
}

/**
 * Met à jour le document sous verrou.
 * Le mutateur reçoit l’objet courant et renvoie le suivant. Les clés
 * qu’il recopie sont conservées ; c’est à lui de ne pas les effacer.
 */
export function updateWorkstationDocument(
  dataDir: string,
  mutator: (current: WorkstationDocument) => WorkstationDocument,
): WorkstationDocument {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = lockPath(dataDir);
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const started = Date.now();
  let owned = false;

  try {
    for (;;) {
      if (tryCreateLock(file, token)) {
        owned = true;
        break;
      }
      removeStaleLock(file);
      if (Date.now() - started >= LOCK_WAIT_MS) {
        throw new Error(
          'Le fichier de configuration est occupé. Réessayez dans un instant.',
        );
      }
      sleepSync(LOCK_POLL_MS);
    }

    const current = readWorkstationDocument(dataDir);
    const next = mutator(current);
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      throw new Error('Le document de configuration doit rester un objet JSON.');
    }

    const destination = workstationConfigPath(dataDir);
    const temporary = `${destination}.tmp`;
    try {
      fs.writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
      fs.renameSync(temporary, destination);
    } catch (error) {
      try {
        fs.unlinkSync(temporary);
      } catch {
        // Pas de temporaire à retirer.
      }
      throw error;
    }
    return next;
  } finally {
    if (owned) {
      releaseOwnLock(file, token);
    }
  }
}
