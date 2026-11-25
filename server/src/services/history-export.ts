/**
 * Export documentaire de l’historique de traçabilité (post-M6).
 *
 * Produit une archive ZIP lisible hors Stério :
 * - `index.csv` — une ligne par cycle ;
 * - `rapports/` — un PDF rapport par cycle (tous statuts) ;
 * - `pieces-jointes/<stem>/` — fichiers au nom d’origine uploadé.
 *
 * Distinct de la sauvegarde technique (`export.ts` : manifest.json + data.json + attachments/).
 * Génération conçue pour des centaines / milliers de cycles : PDF unitaire
 * ajouté au ZIP au fil de l’eau, callbacks de progression pour la jauge UI.
 */

import { createWriteStream } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { and, asc, count, eq } from 'drizzle-orm';
import { ZipArchive } from 'archiver';
import type { CycleStatus } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import {
  attachments,
  cycleItems,
  cycles,
  operators,
  sterilizedInstances,
  sterilizers,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { buildCsvDocument, csvDocumentToBytes } from '../csv/format.js';
import { generateReportPdf } from '../pdf/report.js';
import { formatDateFrPdf } from '../pdf/units.js';
import { getStorage, StorageNotFoundError } from '../storage/index.js';

/** Longueur max du segment « nom stérilisateur » dans un nom de fichier. */
const MAX_STERILIZER_NAME_LEN = 60;

/** En-têtes de l’index CSV (ordre contractuel). */
export const HISTORY_INDEX_HEADERS = [
  'Date du cycle',
  'Numéro de cycle',
  'Stérilisateur',
  'Code stérilisateur',
  'Opérateur',
  'Statut',
  'Fichier rapport',
  'Dossier pièces jointes',
  'Nombre de PJ',
  'Nombre d’exemplaires',
] as const;

/** Phase de progression exposée au job / à l’UI. */
export type HistoryExportBuildPhase =
  | 'listing'
  | 'reports'
  | 'attachments'
  | 'zipping';

/** Callback de progression pendant la construction du ZIP. */
export interface HistoryExportProgress {
  phase: HistoryExportBuildPhase;
  current: number;
  total: number;
}

/** Résultat disque d’un export documentaire. */
export interface HistoryExportArchiveResult {
  archivePath: string;
  filename: string;
  tempDir: string;
}

/** Options injectables (tests). */
export interface BuildHistoryExportOptions {
  /** Notification de progression (phases reports / attachments). */
  onProgress?: (progress: HistoryExportProgress) => void;
}

/** Ligne SQL pas encore finalisée : l’objet n’est pas servi (même contrat que GET /file). */
const PENDING_STORED_PATH_PREFIX = 'pending:';

/** Métadonnées légères d’un cycle pour l’export (sans charge complète). */
interface CycleExportMeta {
  id: number;
  cycleDate: string;
  cycleNumber: number;
  status: CycleStatus;
  sterilizerName: string;
  sterilizerShortCode: string;
  operatorName: string;
  instanceCount: number;
}

/** Ligne d’index collectée pendant la génération. */
interface IndexRow {
  meta: CycleExportMeta;
  reportRelPath: string;
  attachmentsRelDir: string;
  attachmentCount: number;
}

/**
 * Formate un horodatage local en `AAAAMMJJ-HHMMSS` pour le nom d’archive.
 */
function formatExportTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const h = pad(date.getHours());
  const min = pad(date.getMinutes());
  const s = pad(date.getSeconds());
  return `${y}${m}${d}-${h}${min}${s}`;
}

/**
 * Convertit une date ISO `YYYY-MM-DD` en `AAAAMMJJ` pour les noms de fichiers.
 */
export function isoDateToCompact(isoDate: string): string {
  return isoDate.slice(0, 10).replace(/-/g, '');
}

/**
 * Sanitize un segment de nom de fichier (caractères interdits filesystem).
 * Conserve les accents FR ; remplace `<>:"/\|?*` et contrôles par `-`.
 */
export function sanitizeFilenamePart(
  raw: string,
  maxLen = MAX_STERILIZER_NAME_LEN,
): string {
  const cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  const sliced = cleaned.slice(0, maxLen).replace(/-+$/g, '');
  return sliced.length > 0 ? sliced : 'sterilisateur';
}

/**
 * Construit le stem de fichier : `{AAAAMMJJ}_{nCycle}_{shortCode}-{nom}`.
 */
export function buildCycleFileStem(
  cycleDate: string,
  cycleNumber: number,
  shortCode: string,
  sterilizerName: string,
): string {
  const datePart = isoDateToCompact(cycleDate);
  const namePart = sanitizeFilenamePart(sterilizerName);
  const codePart = sanitizeFilenamePart(shortCode, 16);
  return `${datePart}_${cycleNumber}_${codePart}-${namePart}`;
}

/**
 * Garantit l’unicité d’un stem parmi ceux déjà attribués (suffixe -2, -3…).
 */
export function uniquifyStem(baseStem: string, used: Set<string>): string {
  if (!used.has(baseStem)) {
    used.add(baseStem);
    return baseStem;
  }
  let n = 2;
  let candidate = `${baseStem}-${n}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${baseStem}-${n}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Déduplique un nom de fichier d’origine dans un dossier cycle
 * (`photo.jpg`, `photo (2).jpg`…).
 */
export function uniquifyOriginalFilename(
  originalFilename: string,
  used: Set<string>,
): string {
  // Empêche toute traversée : on ne garde que le basenom.
  const safeBase = path.basename(originalFilename.trim() || 'piece-jointe');
  if (!used.has(safeBase)) {
    used.add(safeBase);
    return safeBase;
  }
  const ext = path.extname(safeBase);
  const nameWithoutExt =
    ext.length > 0 ? safeBase.slice(0, -ext.length) : safeBase;
  let n = 2;
  let candidate = `${nameWithoutExt} (${n})${ext}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${nameWithoutExt} (${n})${ext}`;
  }
  used.add(candidate);
  return candidate;
}

/** Libellé français du statut pour l’index CSV. */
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
 * Supprime un dossier temporaire d’export (meilleur effort).
 */
export function cleanupHistoryExportTempDir(tempDir: string): void {
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Nettoyage best-effort.
  }
}

/**
 * Liste tous les cycles avec métadonnées pour l’export (ordre chronologique).
 */
export async function listCyclesForHistoryExport(
  db: SterioDb,
  userId: number,
): Promise<CycleExportMeta[]> {
  const rows = await db
    .select({
      id: cycles.id,
      cycleDate: cycles.cycleDate,
      cycleNumber: cycles.cycleNumber,
      status: cycles.status,
      sterilizerName: sterilizers.name,
      sterilizerShortCode: sterilizers.shortCode,
      operatorName: operators.name,
    })
    .from(cycles)
    .innerJoin(sterilizers, eq(cycles.sterilizerId, sterilizers.id))
    .innerJoin(operators, eq(cycles.operatorId, operators.id))
    .where(eq(cycles.userId, userId))
    .orderBy(asc(cycles.cycleDate), asc(cycles.cycleNumber), asc(cycles.id));

  const countRows = await db
    .select({
      cycleId: cycleItems.cycleId,
      instanceCount: count(sterilizedInstances.id),
    })
    .from(cycleItems)
    .innerJoin(cycles, eq(cycleItems.cycleId, cycles.id))
    .leftJoin(
      sterilizedInstances,
      eq(sterilizedInstances.cycleItemId, cycleItems.id),
    )
    .where(eq(cycles.userId, userId))
    .groupBy(cycleItems.cycleId);

  const countByCycle = new Map<number, number>();
  for (const row of countRows) {
    countByCycle.set(row.cycleId, Number(row.instanceCount) || 0);
  }

  return rows.map((row) => ({
    id: row.id,
    cycleDate: row.cycleDate,
    cycleNumber: row.cycleNumber,
    status: row.status as CycleStatus,
    sterilizerName: row.sterilizerName,
    sterilizerShortCode: row.sterilizerShortCode,
    operatorName: row.operatorName,
    instanceCount: countByCycle.get(row.id) ?? 0,
  }));
}

/**
 * Construit le document `index.csv` à partir des lignes collectées.
 */
export function buildHistoryIndexCsv(rows: IndexRow[]): Buffer {
  const csvRows: Array<Array<string | number>> = [
    [...HISTORY_INDEX_HEADERS],
    ...rows.map((row) => [
      formatDateFrPdf(row.meta.cycleDate),
      row.meta.cycleNumber,
      row.meta.sterilizerName,
      row.meta.sterilizerShortCode,
      row.meta.operatorName,
      statusLabelFr(row.meta.status),
      row.reportRelPath,
      row.attachmentCount > 0 ? row.attachmentsRelDir : '',
      row.attachmentCount,
      row.meta.instanceCount,
    ]),
  ];
  return csvDocumentToBytes(buildCsvDocument(csvRows));
}

/**
 * Construit l’archive ZIP documentaire (rapports + PJ + index).
 *
 * Même avec 0 cycle : ZIP valide contenant uniquement `index.csv` (en-tête).
 */
export async function buildHistoryExportArchive(
  db: SterioDb,
  userId: number,
  options: BuildHistoryExportOptions = {},
): Promise<HistoryExportArchiveResult> {
  const timestamp = formatExportTimestamp();
  const filename = `sterio-historique-${timestamp}.zip`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-hist-'));
  const archivePath = path.join(tempDir, filename);
  const onProgress = options.onProgress;

  const notify = (progress: HistoryExportProgress) => {
    onProgress?.(progress);
  };

  try {
    notify({ phase: 'listing', current: 0, total: 0 });
    const cycleMetas = await listCyclesForHistoryExport(db, userId);
    const total = cycleMetas.length;
    notify({ phase: 'listing', current: 0, total });

    const usedStems = new Set<string>();
    const stemsByCycleId = new Map<number, string>();
    for (const meta of cycleMetas) {
      const base = buildCycleFileStem(
        meta.cycleDate,
        meta.cycleNumber,
        meta.sterilizerShortCode,
        meta.sterilizerName,
      );
      stemsByCycleId.set(meta.id, uniquifyStem(base, usedStems));
    }

    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(archivePath);
      const archive = new ZipArchive({ zlib: { level: 6 } });
      const indexRows: IndexRow[] = [];

      output.on('close', () => resolve());
      output.on('error', reject);
      archive.on('error', reject);
      archive.on('warning', (err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') {
          reject(err);
        }
      });

      archive.pipe(output);

      void (async () => {
        try {
          // --- Pass 1 : rapports PDF ---
          for (let i = 0; i < cycleMetas.length; i += 1) {
            const meta = cycleMetas[i]!;
            const stem = stemsByCycleId.get(meta.id)!;
            const reportRelPath = `rapports/${stem}.pdf`;
            notify({ phase: 'reports', current: i, total });

            const { bytes } = await generateReportPdf(db, userId, meta.id);
            archive.append(Buffer.from(bytes), { name: reportRelPath });

            indexRows.push({
              meta,
              reportRelPath,
              attachmentsRelDir: `pieces-jointes/${stem}`,
              attachmentCount: 0,
            });
            notify({ phase: 'reports', current: i + 1, total });
          }

          // --- Pass 2 : pièces jointes ---
          for (let i = 0; i < cycleMetas.length; i += 1) {
            const meta = cycleMetas[i]!;
            const stem = stemsByCycleId.get(meta.id)!;
            const indexRow = indexRows[i]!;
            notify({ phase: 'attachments', current: i, total });

            const pjRows = await db
              .select({
                originalFilename: attachments.originalFilename,
                storedPath: attachments.storedPath,
              })
              .from(attachments)
              .where(
                and(
                  eq(attachments.userId, userId),
                  eq(attachments.cycleId, meta.id),
                ),
              )
              .orderBy(asc(attachments.id));

            const usedNames = new Set<string>();
            let copied = 0;
            for (const pj of pjRows) {
              // Objet pas encore posé : on saute comme un existsSync false.
              if (pj.storedPath.startsWith(PENDING_STORED_PATH_PREFIX)) {
                continue;
              }
              let buffer: Buffer;
              try {
                buffer = await getStorage().getBuffer(pj.storedPath);
              } catch (error) {
                // Blob absent (orphelin SQL, objet déjà retiré) : on n’échoue pas l’archive.
                if (error instanceof StorageNotFoundError) {
                  continue;
                }
                throw error;
              }
              const zipName = uniquifyOriginalFilename(
                pj.originalFilename,
                usedNames,
              );
              archive.append(buffer, {
                name: `pieces-jointes/${stem}/${zipName}`,
              });
              copied += 1;
            }
            indexRow.attachmentCount = copied;
            notify({ phase: 'attachments', current: i + 1, total });
          }

          // --- Index CSV + finalisation ---
          notify({ phase: 'zipping', current: total, total });
          const indexBytes = buildHistoryIndexCsv(indexRows);
          archive.append(indexBytes, { name: 'index.csv' });

          await archive.finalize();
        } catch (error) {
          reject(error);
        }
      })();
    });

    return { archivePath, filename, tempDir };
  } catch (error) {
    cleanupHistoryExportTempDir(tempDir);
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(
      'Impossible de générer l’archive documentaire de l’historique.',
      500,
      'INTERNAL_ERROR',
    );
  }
}
