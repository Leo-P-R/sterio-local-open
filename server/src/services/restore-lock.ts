/**
 * Verrou de restauration ZIP — **par user** (S3).
 *
 * Pendant une restauration, l'API métier du user concerné est bloquée pour éviter
 * lectures / écritures concurrentes pendant le reload JSON et le remplacement
 * des pièces jointes de ce cabinet uniquement.
 *
 * Cycle :
 * 1. `acquireRestoreLock(userId)` — refuse si ce user restaure déjà ;
 * 2. dump JSON scopé user + swap `attachments/<cycleId>/` de ce user ;
 * 3. `releaseRestoreLock(userId)`.
 */

import { AppError } from '../errors.js';

/** Users en cours de restauration. */
const restoringUsers = new Set<number>();

/**
 * Message utilisateur affiché lorsqu'une requête API est bloquée pendant la restauration.
 */
const RESTORE_IN_PROGRESS_MESSAGE =
  'Une restauration de sauvegarde est en cours. Réessayez dans un instant.';

/**
 * Acquiert le verrou de restauration pour un user.
 *
 * @throws AppError 503 RESTORE_IN_PROGRESS si une restauration est déjà active pour ce user.
 */
export function acquireRestoreLock(userId: number): void {
  if (restoringUsers.has(userId)) {
    throw new AppError(
      RESTORE_IN_PROGRESS_MESSAGE,
      503,
      'RESTORE_IN_PROGRESS',
    );
  }
  restoringUsers.add(userId);
}

/**
 * Libère le verrou de restauration après succès ou échec du hot-swap.
 * Idempotent : sans effet si le verrou n'était pas acquis pour ce user.
 */
export function releaseRestoreLock(userId: number): void {
  restoringUsers.delete(userId);
}

/**
 * Indique si ce cabinet est en train d’être restauré.
 * La sauvegarde planifiée et « Sauvegarder maintenant » s’abstiennent ;
 * la sauvegarde préalable à l’import, elle, ignore ce verrou (c’est l’import qui le tient).
 */
export function isRestoreInProgress(userId: number): boolean {
  return restoringUsers.has(userId);
}

/**
 * Vérifie qu'aucune restauration n'est en cours pour ce user.
 *
 * @throws AppError 503 RESTORE_IN_PROGRESS
 */
export function assertNotRestoring(userId: number): void {
  if (restoringUsers.has(userId)) {
    throw new AppError(
      RESTORE_IN_PROGRESS_MESSAGE,
      503,
      'RESTORE_IN_PROGRESS',
    );
  }
}

/** Réinitialise l'état (tests unitaires uniquement). */
export function resetRestoreLocksForTests(): void {
  restoringUsers.clear();
}
