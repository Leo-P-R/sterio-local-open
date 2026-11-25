/**
 * Utilitaires de manipulation de dates pour les règles métier Stério.
 *
 * Les dates de cycle et DLU sont stockées en ISO `YYYY-MM-DD` (plan §1.4).
 */

import { todayIsoDateLocal } from '@sterio/shared';

import { AppError } from '../errors.js';

/** Horodatage ISO 8601 UTC courant pour updated_at. */
export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Valide et normalise une date de cycle au format `YYYY-MM-DD`.
 * Refuse les dates postérieures à aujourd’hui (fuseau local) ; les dates passées restent permises.
 */
export function requireCycleDate(value: unknown): string {
  const trimmed = requireIsoDate(value, 'La date du cycle');
  const today = todayIsoDateLocal();
  if (trimmed > today) {
    throw new AppError(
      'La date du cycle ne peut pas être postérieure à aujourd’hui.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return trimmed;
}

/**
 * Valide un jour calendaire ISO `YYYY-MM-DD` (sans contrainte « pas dans le futur »).
 * Utilisé pour les filtres de liste où la borne haute peut être la fin du mois.
 */
export function requireIsoDate(value: unknown, fieldLabel = 'La date'): string {
  if (typeof value !== 'string') {
    throw new AppError(`${fieldLabel} est requise.`, 400, 'VALIDATION_ERROR');
  }
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new AppError(
      `${fieldLabel} doit être au format AAAA-MM-JJ.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  const parsed = new Date(`${trimmed}T12:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new AppError(`${fieldLabel} est invalide.`, 400, 'VALIDATION_ERROR');
  }
  return trimmed;
}

/**
 * Calcule la DLU figée : date du cycle + nombre de jours (PRD §7.3).
 */
export function computeDluDate(cycleDate: string, dluDays: number): string {
  const base = new Date(`${cycleDate}T12:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + dluDays);
  return base.toISOString().slice(0, 10);
}

/**
 * Formate la date du cycle en segment `AAAAMMJJ` pour l’identifiant unique (PRD §7.1).
 */
export function formatCycleDateSegment(cycleDate: string): string {
  return cycleDate.replace(/-/g, '');
}
