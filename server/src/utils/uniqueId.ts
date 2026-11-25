/**
 * Génération des identifiants uniques d’exemplaires stérilisés (PRD §7.1).
 *
 * Format : `AAAAMMJJ-SXX-CCC-NN`
 * - AAAAMMJJ : date du cycle ;
 * - SXX : code court du stérilisateur ;
 * - CCC : numéro de cycle (non tronqué) ;
 * - NN : séquence globale au cycle (≥ 2 chiffres si < 10).
 */

import { formatCycleDateSegment } from './dates.js';

/**
 * Formate le numéro séquentiel NN (ex. 4 → « 04 », 12 → « 12 »).
 */
export function formatSequenceSegment(sequenceNumber: number): string {
  if (sequenceNumber < 10) {
    return String(sequenceNumber).padStart(2, '0');
  }
  return String(sequenceNumber);
}

/**
 * Construit l’identifiant unique complet d’un exemplaire stérilisé.
 */
export function buildUniqueId(
  cycleDate: string,
  shortCode: string,
  cycleNumber: number,
  sequenceNumber: number,
): string {
  const datePart = formatCycleDateSegment(cycleDate);
  const cyclePart = String(cycleNumber);
  const sequencePart = formatSequenceSegment(sequenceNumber);
  return `${datePart}-${shortCode}-${cyclePart}-${sequencePart}`;
}
