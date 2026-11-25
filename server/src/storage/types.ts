/**
 * Contrat du stockage des pièces jointes sur disque.
 *
 * La clé objet (posix, séparateur `/`) est l'identifiant. La racine du
 * dossier est fournie par `configureLocalStorage`.
 */

import type { Readable } from 'node:stream';

/**
 * Préfixe interne réservé (sonde), hors données cabinet.
 * Ne jamais placer d’objet user sous `app-health/`.
 */
export const CANARY_OBJECT_KEY = 'app-health/canary';

/**
 * Objet demandé absent. La clé peut figurer dans le message (ce n’est pas un
 * secret). `deleteObject` / `deletePrefix` restent idempotents
 * et ne lèvent pas cette erreur.
 */
export class StorageNotFoundError extends Error {
  constructor(key: string) {
    super(`Objet de stockage introuvable : ${key}`);
    this.name = 'StorageNotFoundError';
  }
}

/** Stockage disque des pièces jointes. */
export interface ObjectStorage {
  put(input: { key: string; body: Buffer; contentType?: string }): Promise<void>;
  getStream(key: string): Promise<Readable>;
  getBuffer(key: string): Promise<Buffer>;
  /** Idempotent : objet déjà absent = succès. */
  deleteObject(key: string): Promise<void>;
  /**
   * Idempotent : préfixe sans objet = succès.
   * Le préfixe est comparé par `startsWith` — d’où le slash final de `userPrefix`.
   * Ne pas « normaliser » en ajoutant un `/`.
   */
  deletePrefix(prefix: string): Promise<void>;
}
