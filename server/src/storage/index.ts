/**
 * Stockage des pièces jointes sur disque.
 *
 * Un seul driver. `configureLocalStorage` pose le singleton au démarrage
 * (et dans les tests). `getStorage` refuse de deviner un dossier si personne
 * ne l'a configuré.
 */

import { assertStorageRootDir } from './config.js';
import { LocalObjectStorage } from './local.js';
import type { ObjectStorage } from './types.js';

export type { ObjectStorage } from './types.js';
export { CANARY_OBJECT_KEY, StorageNotFoundError } from './types.js';
export {
  assertSafeObjectKey,
  assertSafePrefix,
  buildAttachmentObjectKey,
  cyclePrefix,
  userPrefix,
} from './keys.js';
export { sha256Hex } from './checksum.js';
export { LocalObjectStorage } from './local.js';

let storageSingleton: ObjectStorage | null = null;

/**
 * Pose le stockage disque du process.
 * Remplace une instance précédente : un seul dossier par process.
 */
export function configureLocalStorage(rootDir: string): ObjectStorage {
  const storage = new LocalObjectStorage(assertStorageRootDir(rootDir));
  storageSingleton = storage;
  return storage;
}

/** Instance configurée. Lève une erreur française si le démarrage ne l'a pas posée. */
export function getStorage(): ObjectStorage {
  if (!storageSingleton) {
    throw new Error('Le stockage local n’est pas configuré.');
  }
  return storageSingleton;
}

/** Oublie le singleton (tests uniquement). N'efface pas les fichiers. */
export function resetStorageForTests(): void {
  storageSingleton = null;
}
