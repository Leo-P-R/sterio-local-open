/**
 * Clés objet sur disque — layout ADR 012.
 *
 * `users/{userId}/` porte un slash final **obligatoire** : sans lui,
 * `users/1` est un préfixe de `users/11/…` (comparaison `startsWith`).
 * Jamais d’e-mail ni de nom de cabinet dans la clé.
 */

import path from 'node:path';

/**
 * Refuse une clé objet dangereuse (traversée, segments vides, chemin absolu).
 * `..` est interdit en segment **et** en sous-chaîne.
 */
export function assertSafeObjectKey(key: string): void {
  if (typeof key !== 'string' || key.length === 0 || key.trim() === '') {
    throw new Error("Clé d'objet de stockage vide.");
  }
  if (key.startsWith('/')) {
    throw new Error(`Clé d'objet de stockage invalide (chemin absolu) : ${key}`);
  }
  if (key.includes('\\') || key.includes('\0')) {
    throw new Error(`Clé d'objet de stockage invalide : ${key}`);
  }
  if (key.includes('..')) {
    throw new Error(`Clé d'objet de stockage invalide (traversée) : ${key}`);
  }
  if (key.includes('//')) {
    throw new Error(`Clé d'objet de stockage invalide (segment vide) : ${key}`);
  }
  const segments = key.split('/');
  if (segments.some((segment) => segment.length === 0)) {
    throw new Error(`Clé d'objet de stockage invalide (segment vide) : ${key}`);
  }
}

/**
 * Préfixe ListObjectsV2 / `deletePrefix` : slash final autorisé, `//` et
 * traversée toujours refusés. Chaîne vide refusée (éviterait de vider le bucket).
 */
export function assertSafePrefix(prefix: string): void {
  if (typeof prefix !== 'string' || prefix.length === 0 || prefix.trim() === '') {
    throw new Error('Préfixe de stockage vide.');
  }
  if (prefix.startsWith('/')) {
    throw new Error(`Préfixe de stockage invalide (chemin absolu) : ${prefix}`);
  }
  if (prefix.includes('\\') || prefix.includes('\0')) {
    throw new Error(`Préfixe de stockage invalide : ${prefix}`);
  }
  if (prefix.includes('..')) {
    throw new Error(`Préfixe de stockage invalide (traversée) : ${prefix}`);
  }
  if (prefix.includes('//')) {
    throw new Error(`Préfixe de stockage invalide (segment vide) : ${prefix}`);
  }
}

function assertPositiveInt(value: number, label: string): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} doit être un entier strictement positif.`);
  }
}

/**
 * `safeFilename` : basename déjà sûr (T2) ; on re-valide ici (pas de `/`,
 * pas de `..`, pas vide) sans importer `buildSafeStoredFilename`.
 */
function assertSafeFilename(safeFilename: string): void {
  if (typeof safeFilename !== 'string' || safeFilename.trim() === '') {
    throw new Error('Nom de fichier de stockage vide.');
  }
  if (
    safeFilename.includes('/') ||
    safeFilename.includes('\\') ||
    safeFilename.includes('\0') ||
    safeFilename.includes('..')
  ) {
    throw new Error(`Nom de fichier de stockage invalide : ${safeFilename}`);
  }
  if (path.basename(safeFilename) !== safeFilename) {
    throw new Error(`Nom de fichier de stockage invalide : ${safeFilename}`);
  }
}

/** Préfixe cabinet, slash final obligatoire pour l’isolation `users/1/` vs `users/11/`. */
export function userPrefix(userId: number): string {
  assertPositiveInt(userId, 'userId');
  return `users/${userId}/`;
}

/** Préfixe des objets d’un cycle (slash final). */
export function cyclePrefix(userId: number, cycleId: number): string {
  assertPositiveInt(userId, 'userId');
  assertPositiveInt(cycleId, 'cycleId');
  return `users/${userId}/cycles/${cycleId}/`;
}

/**
 * Clé PJ au format ADR 012 :
 * `users/{userId}/cycles/{cycleId}/attachments/{attachmentId}/{safeFilename}`
 */
export function buildAttachmentObjectKey(input: {
  userId: number;
  cycleId: number;
  attachmentId: number;
  safeFilename: string;
}): string {
  assertPositiveInt(input.userId, 'userId');
  assertPositiveInt(input.cycleId, 'cycleId');
  assertPositiveInt(input.attachmentId, 'attachmentId');
  assertSafeFilename(input.safeFilename);
  const key = `users/${input.userId}/cycles/${input.cycleId}/attachments/${input.attachmentId}/${input.safeFilename}`;
  assertSafeObjectKey(key);
  return key;
}
