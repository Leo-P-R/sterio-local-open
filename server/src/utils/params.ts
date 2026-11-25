/**
 * Utilitaires de parsing des paramètres de route HTTP.
 */

import { AppError } from '../errors.js';

/**
 * Convertit un identifiant de route en entier positif.
 * Rejette les valeurs non numériques ou ≤ 0 (erreur 400).
 */
export function parseIdParam(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Identifiant invalide.', 400, 'INVALID_ID');
  }
  return id;
}
