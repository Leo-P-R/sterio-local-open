/**
 * Validations métier communes aux modules de paramétrage (jalon M2).
 *
 * Complète les schémas Fastify par des messages d’erreur explicites en français.
 */

import { AppError } from '../errors.js';

/**
 * Normalise un libellé texte : trim et refus si vide.
 */
export function requireNonEmptyName(value: unknown, fieldLabel: string): string {
  if (typeof value !== 'string') {
    throw new AppError(`${fieldLabel} est requis.`, 400, 'VALIDATION_ERROR');
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new AppError(`${fieldLabel} est requis.`, 400, 'VALIDATION_ERROR');
  }
  return trimmed;
}

/**
 * Normalise une catégorie de dispositif : facultative (PRD §6.2).
 * Omission / null / chaîne blanche → `""` (colonne NOT NULL, sans NULL SQL).
 */
export function normalizeOptionalCategory(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new AppError(
      'La catégorie doit être une chaîne de caractères.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return value.trim();
}

/**
 * Vérifie qu’un entier représentant une DLU est strictement positif.
 */
export function requirePositiveDluDays(value: unknown): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(
      'La DLU doit être un nombre entier strictement positif (en jours).',
      400,
      'VALIDATION_ERROR',
    );
  }
  return num;
}

/**
 * Vérifie qu’un compteur de cycle est un entier ≥ 0.
 */
export function requireNonNegativeCycleNumber(value: unknown): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0) {
    throw new AppError(
      'Le numéro de cycle actuel doit être un entier supérieur ou égal à 0.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return num;
}
