/**
 * Primitives CSV réutilisables pour les exports tabulaires Stério.
 *
 * Convention produit : séparateur point-virgule (Excel FR), UTF-8 avec BOM
 * pour que les accents s’ouvrent correctement sous Excel Windows, fins de
 * ligne CRLF. Pas de dépendance externe — le module reste greffable pour
 * d’autres exports (multi-cycles, statistiques…) sans refonte.
 */

/** BOM UTF-8 — signal Excel pour interpréter correctement l’encodage. */
export const CSV_UTF8_BOM = '\uFEFF';

/** Séparateur de cellules (Excel français / import logiciels d’étiquettes). */
export const CSV_SEPARATOR = ';';

/** Fin de ligne Windows (compatibilité Excel). */
export const CSV_LINE_ENDING = '\r\n';

/**
 * Échappe une cellule au format CSV « point-virgule ».
 * Entoure de guillemets si la valeur contient `;`, `"` ou un saut de ligne ;
 * double les guillemets internes.
 */
export function escapeCsvCell(value: string | number): string {
  const text = String(value);
  const needsQuotes =
    text.includes(CSV_SEPARATOR) ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r');

  if (!needsQuotes) {
    return text;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Assemble une ligne CSV à partir des cellules (déjà brutes, non échappées).
 */
export function joinCsvRow(cells: ReadonlyArray<string | number>): string {
  return cells.map(escapeCsvCell).join(CSV_SEPARATOR);
}

/**
 * Construit le document CSV complet : BOM + lignes jointes par CRLF.
 * Une ligne finale vide n’est pas ajoutée (Excel l’accepte sans).
 */
export function buildCsvDocument(rows: ReadonlyArray<ReadonlyArray<string | number>>): string {
  const body = rows.map(joinCsvRow).join(CSV_LINE_ENDING);
  return `${CSV_UTF8_BOM}${body}`;
}

/**
 * Encode un document CSV (chaîne Unicode avec BOM) en octets UTF-8.
 */
export function csvDocumentToBytes(document: string): Buffer {
  return Buffer.from(document, 'utf8');
}
