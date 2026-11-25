/**
 * Helpers d’affichage partagés — valeurs absentes / vides en interface.
 */

import type { CycleStatus } from '@sterio/shared';

/**
 * Affiche une catégorie de dispositif ou un tiret cadratin si absente.
 * Aligné sur le stockage en chaîne vide (pas de NULL) côté serveur.
 */
export function displayCategory(category: string | null | undefined): string {
  const trimmed = category?.trim() ?? '';
  return trimmed || '—';
}

/**
 * Formate une date ISO (AAAA-MM-JJ ou datetime) en JJ/MM/AAAA pour l’interface.
 */
export function formatDateFr(isoDate: string): string {
  const datePart = isoDate.slice(0, 10);
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

/**
 * Libellé français du statut d’un cycle (badges tableau de bord, fiche cycle).
 */
export function cycleStatusLabel(status: CycleStatus): string {
  switch (status) {
    case 'conforme':
      return 'Conforme';
    case 'non_conforme':
      return 'Non conforme';
    case 'test':
      return 'Test';
  }
}
