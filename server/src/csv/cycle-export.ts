/**
 * Export CSV d’un cycle de stérilisation (1 ligne = 1 exemplaire / étiquette).
 *
 * Usage principal : import dans un logiciel tiers de génération d’étiquettes
 * lorsque l’utilisateur préfère composer ses propres étiquettes. Les données
 * affichées (nom, catégorie, DLU) sont les valeurs figées `*_frozen` — jamais
 * recalculées depuis le catalogue.
 *
 * L’API renvoie toujours un CSV valide (en-tête + 0 ligne de données s’il n’y
 * a aucune instance) ; l’UI grise le bouton sur la fiche cycle.
 */

import type { Cycle, CycleStatus } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { formatDateFrPdf } from '../pdf/units.js';
import { getCycleById } from '../services/cycles.js';
import { buildCsvDocument, csvDocumentToBytes } from './format.js';

/**
 * En-têtes français figés (ordre produit contractuel).
 * Ne pas réordonner ni enrichir sans décision produit explicite.
 */
export const CYCLE_CSV_HEADERS = [
  'Identifiant unique',
  'Nom du dispositif',
  'Catégorie',
  'DLU',
  'Date du cycle',
  'Numéro de cycle',
  'Stérilisateur',
  'Code stérilisateur',
  'Opérateur',
  'Statut',
] as const;

/** Libellé français du statut pour la colonne CSV. */
function statusLabelFr(status: CycleStatus): string {
  switch (status) {
    case 'conforme':
      return 'Conforme';
    case 'non_conforme':
      return 'Non conforme';
    case 'test':
      return 'Test';
  }
}

/**
 * Aplatit la charge en une ligne CSV par exemplaire, ordre de séquence
 * (même logique que le PDF d’étiquettes).
 */
function collectCsvRows(cycle: Cycle): string[][] {
  const rows: string[][] = [];
  const statusFr = statusLabelFr(cycle.status);
  const cycleDateFr = formatDateFrPdf(cycle.cycleDate);
  const cycleNumber = String(cycle.cycleNumber);

  for (const item of cycle.items) {
    const sorted = [...item.instances].sort(
      (a, b) => a.sequenceNumber - b.sequenceNumber,
    );
    for (const inst of sorted) {
      rows.push([
        inst.uniqueId,
        item.deviceNameFrozen,
        item.deviceCategoryFrozen,
        formatDateFrPdf(item.dluDateFrozen),
        cycleDateFr,
        cycleNumber,
        cycle.sterilizerName,
        cycle.sterilizerShortCode,
        cycle.operatorName,
        statusFr,
      ]);
    }
  }

  return rows;
}

/**
 * Construit le nom de fichier téléchargeable : `cycle-{n}-{YYYY-MM-DD}.csv`.
 */
export function buildCycleCsvFilename(cycleNumber: number, cycleDate: string): string {
  const datePart = cycleDate.slice(0, 10);
  return `cycle-${cycleNumber}-${datePart}.csv`;
}

/**
 * Génère le CSV d’export d’un cycle (BOM UTF-8, séparateur `;`).
 */
export async function generateCycleCsv(
  db: SterioDb,
  userId: number,
  cycleId: number,
): Promise<{ bytes: Buffer; filename: string }> {
  const cycle = await getCycleById(db, userId, cycleId);
  const dataRows = collectCsvRows(cycle);
  const document = buildCsvDocument([
    [...CYCLE_CSV_HEADERS],
    ...dataRows,
  ]);
  const bytes = csvDocumentToBytes(document);
  const filename = buildCycleCsvFilename(cycle.cycleNumber, cycle.cycleDate);
  return { bytes, filename };
}
