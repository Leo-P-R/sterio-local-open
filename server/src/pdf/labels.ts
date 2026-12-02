/**
 * Génération du PDF d’étiquettes d’un cycle (PRD §8.2).
 *
 * Règles :
 * - Cycle conforme : 1 page = 1 étiquette = 1 exemplaire stérilisé ;
 *   dimensions et type de code lus depuis `settings` ; symbole = identifiant seul ;
 *   données figées (`*_frozen`) — jamais recalculées depuis le catalogue.
 * - Cycle de test : 1 seule page aux mêmes dimensions, sans code scannable ni
 *   identifiant — mention « Cycle de test », date, stérilisateur, n° de cycle,
 *   opérateur. Téléchargement manuel uniquement (pas d’auto après le wizard).
 * - Cycle non conforme : refus métier (aucune étiquette).
 * - À 20×30 mm : wrap des noms longs ; champs critiques jamais tronqués.
 */

import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Cycle, LabelCodeType } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { AppError } from '../errors.js';
import { getCycleById } from '../services/cycles.js';
import { getLabelDimensions } from '../services/settings.js';
import { embedPdfFonts, type EmbeddedPdfFonts } from './fonts.js';
import { generateLabelCodePng } from './label-code.js';
import {
  computeLabelPageLayout,
  wrapNameWithBudget,
  type ConformLabelContent,
} from './label-layout.js';
import {
  fitFontSize,
  formatDateFrPdf,
  mmToPt,
  wrapTextToLines,
} from './units.js';

/** Couleur texte principale des étiquettes (proche du vert sauge UI). */
const INK = rgb(0.2, 0.28, 0.24);

/** Une étiquette conforme = un exemplaire avec ses métadonnées figées. */
type LabelPayload = ConformLabelContent;

/** Contenu textuel de l’étiquette unique d’un cycle de test. */
interface TestLabelPayload {
  cycleNumber: number;
  sterilizerName: string;
  operatorName: string;
  cycleDate: string;
}

/**
 * Aplatit la charge conforme en une liste d’étiquettes (ordre de séquence).
 */
function collectLabels(cycle: Cycle): LabelPayload[] {
  const labels: LabelPayload[] = [];

  for (const item of cycle.items) {
    const sorted = [...item.instances].sort(
      (a, b) => a.sequenceNumber - b.sequenceNumber,
    );
    for (const inst of sorted) {
      labels.push({
        uniqueId: inst.uniqueId,
        deviceName: item.deviceNameFrozen,
        dluDate: item.dluDateFrozen,
        cycleNumber: cycle.cycleNumber,
        sterilizerName: cycle.sterilizerName,
        cycleDate: cycle.cycleDate,
      });
    }
  }

  return labels;
}

/**
 * Dessine des lignes centrées ou alignées à gauche, en décrémentant y.
 * Retourne le nouveau y (sous la dernière ligne).
 */
function drawLines(
  page: PDFPage,
  lines: string[],
  x: number,
  y: number,
  size: number,
  font: PDFFont,
  contentWidth: number,
  centered: boolean,
  lineGap: number,
): number {
  let cursorY = y;
  for (const line of lines) {
    const width = font.widthOfTextAtSize(line, size);
    const drawX = centered ? x + (contentWidth - width) / 2 : x;
    page.drawText(line, { x: drawX, y: cursorY, size, font, color: INK });
    cursorY -= size + lineGap;
  }
  return cursorY;
}

/**
 * Dessine une page d’étiquette conforme aux dimensions données.
 * Les positions, tailles et textes viennent du calcul : rien n’est remesuré ici.
 */
async function drawLabelPage(
  doc: PDFDocument,
  fonts: EmbeddedPdfFonts,
  label: LabelPayload,
  widthPt: number,
  heightPt: number,
  labelCodeType: LabelCodeType,
): Promise<void> {
  const page = doc.addPage([widthPt, heightPt]);
  const layout = computeLabelPageLayout(fonts, label, widthPt, heightPt, labelCodeType);

  for (const block of layout.blocks) {
    if (!block.visible) {
      continue;
    }

    if (block.image) {
      const codePng = await generateLabelCodePng({
        type: labelCodeType,
        payload: label.uniqueId,
        pixelWidth: block.image.pixelWidth,
        pixelHeight: block.image.pixelHeight,
      });
      const codeImage = await doc.embedPng(codePng);
      page.drawImage(codeImage, {
        x: block.image.x,
        y: block.image.y,
        width: block.image.width,
        height: block.image.height,
      });
      continue;
    }

    for (const run of block.runs) {
      page.drawText(run.text, {
        x: run.x,
        y: run.y,
        size: run.size,
        font: run.font === 'bold' ? fonts.bold : fonts.regular,
        color: INK,
      });
    }
  }
}

/**
 * PDF d’une seule étiquette conforme, même dessin que le cycle complet.
 */
export async function renderConformLabelPdf(
  content: ConformLabelContent,
  widthMm: number,
  heightMm: number,
  codeType: LabelCodeType,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = await embedPdfFonts(doc);
  await drawLabelPage(
    doc,
    fonts,
    content,
    mmToPt(widthMm),
    mmToPt(heightMm),
    codeType,
  );
  return doc.save();
}

/**
 * Dessine l’étiquette unique d’un cycle de test (texte seul, sans symbole).
 *
 * Contenu figé produit : « Cycle de test », date, stérilisateur, n° de cycle,
 * opérateur — aucun identifiant, aucune DLU, aucun code scannable.
 */
function drawTestLabelPage(
  doc: PDFDocument,
  fonts: EmbeddedPdfFonts,
  label: TestLabelPayload,
  widthPt: number,
  heightPt: number,
): void {
  const page = doc.addPage([widthPt, heightPt]);
  const margin = Math.max(2.5, Math.min(widthPt, heightPt) * 0.06);
  const contentWidth = widthPt - margin * 2;
  const minSide = Math.min(widthPt, heightPt);
  const bottomLimit = margin * 0.6;

  // Titre centré en haut — signal principal « cycle de test ».
  const title = 'Cycle de test';
  const titlePreferred = Math.max(6, minSide * 0.12);
  const titleSize = fitFontSize(title, fonts.bold, titlePreferred, contentWidth, 4.5);
  let y = heightPt - margin - titleSize;
  page.drawText(title, {
    x: margin + (contentWidth - fonts.bold.widthOfTextAtSize(title, titleSize)) / 2,
    y,
    size: titleSize,
    font: fonts.bold,
    color: INK,
  });

  const metaPreferred = Math.max(3.8, minSide * 0.07);
  const metaSize = Math.min(
    metaPreferred,
    fitFontSize('Cycle n° 99999', fonts.regular, metaPreferred, contentWidth, 3),
  );

  y -= titleSize * 0.45;

  // Date du cycle (jamais tronquée).
  const dateLine = formatDateFrPdf(label.cycleDate);
  const dateSize = fitFontSize(dateLine, fonts.regular, metaPreferred, contentWidth, 3);
  const dateLines =
    fonts.regular.widthOfTextAtSize(dateLine, dateSize) <= contentWidth
      ? [dateLine]
      : wrapTextToLines(dateLine, fonts.regular, dateSize, contentWidth);
  y = drawLines(
    page,
    dateLines,
    margin,
    y - dateSize,
    dateSize,
    fonts.regular,
    contentWidth,
    true,
    1,
  );

  y -= 3;

  // Stérilisateur (wrap, ellipse en dernier recours).
  if (y - metaSize > bottomLimit) {
    const sterMaxLines = y - bottomLimit > metaSize * 3.5 ? 2 : 1;
    const sterLines = wrapNameWithBudget(
      label.sterilizerName,
      fonts.regular,
      metaSize,
      contentWidth,
      sterMaxLines,
    );
    y = drawLines(
      page,
      sterLines,
      margin,
      y - metaSize,
      metaSize,
      fonts.regular,
      contentWidth,
      true,
      1,
    );
  }

  y -= 2;

  // N° de cycle (jamais tronqué).
  const cycleLine = `Cycle n° ${label.cycleNumber}`;
  const cycleSize = fitFontSize(cycleLine, fonts.bold, metaPreferred, contentWidth, 3);
  if (y - cycleSize > bottomLimit) {
    y = drawLines(
      page,
      [cycleLine],
      margin,
      y - cycleSize,
      cycleSize,
      fonts.bold,
      contentWidth,
      true,
      1,
    );
  }

  y -= 2;

  // Opérateur (wrap, ellipse en dernier recours).
  if (y - metaSize > bottomLimit) {
    const opMaxLines = y - bottomLimit > metaSize * 2.5 ? 2 : 1;
    const opLines = wrapNameWithBudget(
      label.operatorName,
      fonts.regular,
      metaSize,
      contentWidth,
      opMaxLines,
    );
    drawLines(
      page,
      opLines,
      margin,
      y - metaSize,
      metaSize,
      fonts.regular,
      contentWidth,
      true,
      1,
    );
  }
}

/**
 * Génère le PDF d’étiquettes pour un cycle conforme ou de test.
 * @throws AppError 400 si le cycle est non conforme ; 404 si introuvable.
 */
export async function generateLabelsPdf(
  db: SterioDb,
  userId: number,
  cycleId: number,
): Promise<{ bytes: Uint8Array; filename: string }> {
  const cycle = await getCycleById(db, userId, cycleId);

  if (cycle.status === 'non_conforme') {
    throw new AppError(
      'Impossible de générer des étiquettes pour un cycle non conforme.',
      400,
      'LABELS_NOT_ALLOWED',
    );
  }

  const { labelWidthMm, labelHeightMm, labelCodeType } = await getLabelDimensions(db, userId);
  const widthPt = mmToPt(labelWidthMm);
  const heightPt = mmToPt(labelHeightMm);

  const doc = await PDFDocument.create();
  const fonts = await embedPdfFonts(doc);

  // --- Cycle de test : une seule page textuelle, sans code ---
  if (cycle.status === 'test') {
    drawTestLabelPage(
      doc,
      fonts,
      {
        cycleNumber: cycle.cycleNumber,
        sterilizerName: cycle.sterilizerName,
        operatorName: cycle.operatorName,
        cycleDate: cycle.cycleDate,
      },
      widthPt,
      heightPt,
    );

    const bytes = await doc.save();
    return {
      bytes,
      filename: `etiquette-cycle-${cycle.cycleNumber}.pdf`,
    };
  }

  // --- Cycle conforme : une page par exemplaire ---
  const labels = collectLabels(cycle);
  if (labels.length === 0) {
    throw new AppError(
      'Ce cycle conforme ne contient aucun exemplaire à étiqueter.',
      400,
      'LABELS_EMPTY',
    );
  }

  for (const label of labels) {
    await drawLabelPage(doc, fonts, label, widthPt, heightPt, labelCodeType);
  }

  const bytes = await doc.save();
  const filename = `etiquettes-cycle-${cycle.cycleNumber}.pdf`;
  return { bytes, filename };
}
