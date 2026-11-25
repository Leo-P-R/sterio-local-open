/**
 * Génération du PDF A4 « Dossier de traçabilité » patient (PRD §8.3).
 *
 * Page de couverture (identité, code DT-, date d’émission) puis tableau(x)
 * des exemplaires figés. Données exclusivement depuis le snapshot dossier.
 * Branding Stério sur la couverture (logo, bande émeraude, mention) ;
 * pages tableau : bande émeraude seule (pas de logo cabinet — hors v1).
 */

import { PDFDocument, type PDFPage, type PDFFont } from 'pdf-lib';
import type { CycleStatus, TraceabilityDossier } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { getTraceabilityDossierById } from '../services/traceability-dossiers.js';
import {
  A4_HEIGHT,
  A4_WIDTH,
  drawBrandFooter,
  drawBrandedTitleHeader,
  embedSterioLogo,
  INK,
  LINE,
  MUTED,
  PAGE_MARGIN as MARGIN,
  startContinuationPage,
} from './branding.js';
import { embedPdfFonts, type EmbeddedPdfFonts } from './fonts.js';
import { formatDateFrPdf, truncateToWidth, wrapTextToLines } from './units.js';

const ROW_FONT_SIZE = 8;
const ID_FONT_SIZE = 7;

/** Colonnes du tableau exemplaires (largeur utile ~499 pt). */
const COLS = {
  uniqueId: MARGIN,
  device: MARGIN + 118,
  dlu: MARGIN + 210,
  cycleDate: MARGIN + 262,
  cycleNum: MARGIN + 318,
  sterilizer: MARGIN + 350,
  operator: MARGIN + 430,
} as const;

/** Libellé français du statut. */
function statusLabelFr(status: CycleStatus | string): string {
  switch (status) {
    case 'conforme':
      return 'Conforme';
    case 'non_conforme':
      return 'Non conforme';
    case 'test':
      return 'Test';
    default:
      return String(status);
  }
}

/** Ligne horizontale fine. */
function drawHLine(page: PDFPage, y: number, x0: number, x1: number): void {
  page.drawLine({
    start: { x: x0, y },
    end: { x: x1, y },
    thickness: 0.6,
    color: LINE,
  });
}

/** Texte avec retour à la ligne ; retourne le Y bas. */
function drawWrappedText(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  maxWidth: number,
  lineGap = 3,
  color = INK,
): number {
  const lines = wrapTextToLines(text, font, size, maxWidth);
  let cursorY = y;
  for (const line of lines) {
    page.drawText(line, { x, y: cursorY, size, font, color });
    cursorY -= size + lineGap;
  }
  return cursorY;
}

/** En-têtes de colonnes du tableau. */
function drawTableHeaders(
  page: PDFPage,
  fonts: EmbeddedPdfFonts,
  y: number,
): number {
  const size = 7;
  page.drawText('Identifiant', {
    x: COLS.uniqueId,
    y,
    size,
    font: fonts.bold,
    color: MUTED,
  });
  page.drawText('Dispositif', {
    x: COLS.device,
    y,
    size,
    font: fonts.bold,
    color: MUTED,
  });
  page.drawText('DLU', {
    x: COLS.dlu,
    y,
    size,
    font: fonts.bold,
    color: MUTED,
  });
  page.drawText('Date cycle', {
    x: COLS.cycleDate,
    y,
    size,
    font: fonts.bold,
    color: MUTED,
  });
  page.drawText('N°', {
    x: COLS.cycleNum,
    y,
    size,
    font: fonts.bold,
    color: MUTED,
  });
  page.drawText('Stérilisateur', {
    x: COLS.sterilizer,
    y,
    size,
    font: fonts.bold,
    color: MUTED,
  });
  page.drawText('Opérateur', {
    x: COLS.operator,
    y,
    size,
    font: fonts.bold,
    color: MUTED,
  });
  drawHLine(page, y - 4, MARGIN, A4_WIDTH - MARGIN);
  return y - 14;
}

/**
 * Ajoute une nouvelle page tableau avec en-têtes.
 */
function newTablePage(
  doc: PDFDocument,
  fonts: EmbeddedPdfFonts,
  dossierCode: string,
): { page: PDFPage; y: number } {
  const { page, y: topY } = startContinuationPage(doc);
  let y = topY;
  page.drawText(`Dossier ${dossierCode} — dispositifs`, {
    x: MARGIN,
    y,
    size: 11,
    font: fonts.bold,
    color: INK,
  });
  y -= 22;
  y = drawTableHeaders(page, fonts, y);
  return { page, y };
}

/**
 * Génère le PDF du dossier de traçabilité à partir des données figées.
 */
export async function generateTraceabilityDossierPdf(
  db: SterioDb,
  userId: number,
  dossierId: number,
): Promise<{ bytes: Uint8Array; filename: string }> {
  const dossier: TraceabilityDossier = await getTraceabilityDossierById(db, userId, dossierId);

  const doc = await PDFDocument.create();
  const fonts = await embedPdfFonts(doc);
  const logo = await embedSterioLogo(doc);

  // --- Page de couverture brandée ---
  const cover = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  let y = drawBrandedTitleHeader(
    cover,
    fonts,
    logo,
    'Dossier de traçabilité',
    20,
  );
  drawBrandFooter(cover, fonts.regular);

  cover.drawText(`Identifiant : ${dossier.dossierCode}`, {
    x: MARGIN,
    y,
    size: 12,
    font: fonts.bold,
    color: INK,
  });
  y -= 28;

  const patientLine = `${dossier.patientFirstName} ${dossier.patientLastName}`;
  cover.drawText('Patient', {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.bold,
    color: MUTED,
  });
  y -= 16;
  y = drawWrappedText(
    cover,
    patientLine,
    MARGIN,
    y,
    fonts.regular,
    14,
    A4_WIDTH - 2 * MARGIN,
  );
  y -= 8;

  cover.drawText(
    `Date de naissance : ${formatDateFrPdf(dossier.patientBirthDate)}`,
    {
      x: MARGIN,
      y,
      size: 11,
      font: fonts.regular,
      color: INK,
    },
  );
  y -= 20;

  const issuedDate = formatDateFrPdf(dossier.createdAt.slice(0, 10));
  cover.drawText(`Date d’émission : ${issuedDate}`, {
    x: MARGIN,
    y,
    size: 11,
    font: fonts.regular,
    color: INK,
  });
  y -= 20;

  cover.drawText(
    `Nombre de dispositifs : ${dossier.items.length}`,
    {
      x: MARGIN,
      y,
      size: 11,
      font: fonts.regular,
      color: INK,
    },
  );
  y -= 36;

  drawHLine(cover, y, MARGIN, A4_WIDTH - MARGIN);
  y -= 20;

  cover.drawText(
    'Ce document détaille les dispositifs stérilisés associés au patient,',
    {
      x: MARGIN,
      y,
      size: 9,
      font: fonts.regular,
      color: MUTED,
    },
  );
  y -= 12;
  cover.drawText(
    'avec le détail des cycles de stérilisation dont ils proviennent.',
    {
      x: MARGIN,
      y,
      size: 9,
      font: fonts.regular,
      color: MUTED,
    },
  );

  // --- Pages tableau ---
  if (dossier.items.length === 0) {
    const { page: empty, y: emptyY } = startContinuationPage(doc);
    empty.drawText('Aucun dispositif dans ce dossier.', {
      x: MARGIN,
      y: emptyY,
      size: 11,
      font: fonts.regular,
      color: MUTED,
    });
  } else {
    let table = newTablePage(doc, fonts, dossier.dossierCode);

    for (const item of dossier.items) {
      const sterilizerLabel = `${item.sterilizerShortCodeFrozen} ${item.sterilizerNameFrozen}`;
      const lineHeight = ROW_FONT_SIZE + 10;

      if (table.y < MARGIN + lineHeight + 20) {
        table = newTablePage(doc, fonts, dossier.dossierCode);
      }

      const rowY = table.y;

      table.page.drawText(
        truncateToWidth(item.uniqueIdFrozen, fonts.regular, ID_FONT_SIZE, 112),
        {
          x: COLS.uniqueId,
          y: rowY,
          size: ID_FONT_SIZE,
          font: fonts.regular,
          color: INK,
        },
      );
      table.page.drawText(
        truncateToWidth(item.deviceNameFrozen, fonts.regular, ROW_FONT_SIZE, 88),
        {
          x: COLS.device,
          y: rowY,
          size: ROW_FONT_SIZE,
          font: fonts.regular,
          color: INK,
        },
      );
      table.page.drawText(formatDateFrPdf(item.dluDateFrozen), {
        x: COLS.dlu,
        y: rowY,
        size: ROW_FONT_SIZE,
        font: fonts.regular,
        color: INK,
      });
      table.page.drawText(formatDateFrPdf(item.cycleDateFrozen), {
        x: COLS.cycleDate,
        y: rowY,
        size: ROW_FONT_SIZE,
        font: fonts.regular,
        color: INK,
      });
      table.page.drawText(String(item.cycleNumberFrozen), {
        x: COLS.cycleNum,
        y: rowY,
        size: ROW_FONT_SIZE,
        font: fonts.regular,
        color: INK,
      });
      table.page.drawText(
        truncateToWidth(sterilizerLabel, fonts.regular, ROW_FONT_SIZE, 76),
        {
          x: COLS.sterilizer,
          y: rowY,
          size: ROW_FONT_SIZE,
          font: fonts.regular,
          color: INK,
        },
      );
      table.page.drawText(
        truncateToWidth(item.operatorNameFrozen, fonts.regular, ROW_FONT_SIZE, 70),
        {
          x: COLS.operator,
          y: rowY,
          size: ROW_FONT_SIZE,
          font: fonts.regular,
          color: INK,
        },
      );

      // Deuxième ligne : catégorie + statut (compact)
      const category =
        item.deviceCategoryFrozen.trim() || '—';
      const meta = `${category} · ${statusLabelFr(item.cycleStatusFrozen)}`;
      table.page.drawText(
        truncateToWidth(meta, fonts.regular, 7, A4_WIDTH - 2 * MARGIN - 120),
        {
          x: COLS.device,
          y: rowY - 10,
          size: 7,
          font: fonts.regular,
          color: MUTED,
        },
      );

      table.y = rowY - lineHeight - 4;
      drawHLine(table.page, table.y + 6, MARGIN, A4_WIDTH - MARGIN);
    }
  }

  const bytes = await doc.save();
  const filename = `dossier-${dossier.dossierCode}.pdf`;
  return { bytes, filename };
}
