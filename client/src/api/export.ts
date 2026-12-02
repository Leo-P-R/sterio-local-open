/**
 * Client API — export / sauvegarde complète (ZIP base + pièces jointes).
 */

import { downloadBlob } from './download';

/**
 * Propose l’enregistrement de l’archive de sauvegarde horodatée (`GET /api/export`).
 */
export async function downloadExportArchive(): Promise<void> {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const fallback = `sterio-export-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.zip`;
  await downloadBlob('/api/export', fallback);
}
