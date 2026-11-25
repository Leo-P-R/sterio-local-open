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
  fitFontSize,
  formatDateFrPdf,
  mmToPt,
  truncateToWidth,
  wrapTextToLines,
  wrapUniqueId,
} from './units.js';

/** Couleur texte principale des étiquettes (proche du vert sauge UI). */
const INK = rgb(0.2, 0.28, 0.24);

/** Une étiquette conforme = un exemplaire avec ses métadonnées figées. */
interface LabelPayload {
  uniqueId: string;
  deviceName: string;
  dluDate: string;
  cycleNumber: number;
  sterilizerName: string;
  cycleDate: string;
}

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
 * Indique si le type de code produit un symbole carré (QR, Data Matrix).
 */
function isSquareCodeType(type: LabelCodeType): boolean {
  return type === 'qr' || type === 'datamatrix';
}

/**
 * Calcule les dimensions d’affichage (pt) et de rasterisation (px) du symbole
 * selon le type choisi dans les paramètres.
 *
 * - Carré (qr / datamatrix) : taille max bornée par la largeur utile et la hauteur
 *   de page, centré en haut ; le texte s’empile en dessous.
 * - Bande (code128) : pleine largeur utile, hauteur clampée pour rester scannable
 *   sans monopoliser l’étiquette ; le texte conserve la même pile qu’avant.
 */
function computeCodeLayout(
  labelCodeType: LabelCodeType,
  contentWidth: number,
  heightPt: number,
  minSide: number,
): { codeWidthPt: number; codeHeightPt: number; pixelWidth: number; pixelHeight: number } {
  if (isSquareCodeType(labelCodeType)) {
    const qrMax = Math.min(contentWidth, heightPt * 0.34, minSide * 0.45);
    const codeSize = Math.max(18, qrMax);
    const pixels = Math.max(96, Math.round(codeSize * 4));
    return {
      codeWidthPt: codeSize,
      codeHeightPt: codeSize,
      pixelWidth: pixels,
      pixelHeight: pixels,
    };
  }

  // Code 128 : bande horizontale pleine largeur, hauteur proportionnelle au petit côté.
  const barHeight = Math.max(10, Math.min(contentWidth * 0.22, minSide * 0.16));
  const pixelWidth = Math.max(96, Math.round(contentWidth * 4));
  const pixelHeight = Math.max(48, Math.round(barHeight * 4));
  return {
    codeWidthPt: contentWidth,
    codeHeightPt: barHeight,
    pixelWidth,
    pixelHeight,
  };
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
 * Wrappe un libellé long ; ellipse uniquement en dernier recours
 * si le budget de lignes est dépassé (noms dispositif / stérilisateur).
 */
function wrapNameWithBudget(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines = wrapTextToLines(text, font, size, maxWidth);
  if (lines.length <= maxLines) {
    return lines;
  }
  const kept = lines.slice(0, maxLines);
  const last = kept[maxLines - 1]!;
  kept[maxLines - 1] = truncateToWidth(last, font, size, maxWidth);
  return kept;
}

/**
 * Dessine une page d’étiquette conforme aux dimensions données.
 *
 * Priorité lisibilité (dès 20×30 mm) :
 * - identifiant et DLU : réduction de police + wrap, jamais tronqués ;
 * - n° de cycle et date : jamais tronqués ;
 * - noms longs : wrap multi-lignes, ellipse seulement en dernier recours.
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
  const margin = Math.max(2.5, Math.min(widthPt, heightPt) * 0.04);
  const contentWidth = widthPt - margin * 2;
  const minSide = Math.min(widthPt, heightPt);
  const bottomLimit = margin * 0.6;

  const { codeWidthPt, codeHeightPt, pixelWidth, pixelHeight } = computeCodeLayout(
    labelCodeType,
    contentWidth,
    heightPt,
    minSide,
  );

  const codePng = await generateLabelCodePng({
    type: labelCodeType,
    payload: label.uniqueId,
    pixelWidth,
    pixelHeight,
  });
  const codeImage = await doc.embedPng(codePng);

  let y = heightPt - margin - codeHeightPt;
  page.drawImage(codeImage, {
    x: margin + (contentWidth - codeWidthPt) / 2,
    y,
    width: codeWidthPt,
    height: codeHeightPt,
  });

  // --- Identifiant unique (jamais tronqué) ---
  const idPreferred = Math.max(3.2, minSide * 0.055);
  const { size: idSize, lines: idLines } = wrapUniqueId(
    label.uniqueId,
    fonts.regular,
    idPreferred,
    contentWidth,
    2.8,
  );
  y -= 2;
  y = drawLines(
    page,
    idLines,
    margin,
    y - idSize,
    idSize,
    fonts.regular,
    contentWidth,
    true,
    1,
  );

  // --- Nom du dispositif (wrap, ellipse en dernier recours) ---
  const namePreferred = Math.max(4.5, minSide * 0.075);
  const nameSize = Math.min(
    namePreferred,
    fitFontSize(label.deviceName.split(/\s+/)[0] ?? label.deviceName, fonts.bold, namePreferred, contentWidth, 3.5),
  );
  const nameMaxLines = y - bottomLimit > nameSize * 3.5 ? 2 : 1;
  const nameLines = wrapNameWithBudget(
    label.deviceName,
    fonts.bold,
    nameSize,
    contentWidth,
    nameMaxLines,
  );
  y -= 2;
  y = drawLines(
    page,
    nameLines,
    margin,
    y - nameSize,
    nameSize,
    fonts.bold,
    contentWidth,
    false,
    1,
  );

  // --- DLU (jamais tronquée) ---
  const dluLabel = `DLU ${formatDateFrPdf(label.dluDate)}`;
  const dluPreferred = Math.max(5, minSide * 0.09);
  const dluSize = fitFontSize(dluLabel, fonts.bold, dluPreferred, contentWidth, 3.2);
  // Contrôle final : si encore trop large (minSize atteint), wrap forcé.
  const dluLines =
    fonts.bold.widthOfTextAtSize(dluLabel, dluSize) <= contentWidth
      ? [dluLabel]
      : wrapTextToLines(dluLabel, fonts.bold, dluSize, contentWidth);
  y -= 2;
  y = drawLines(
    page,
    dluLines,
    margin,
    y - dluSize,
    dluSize,
    fonts.bold,
    contentWidth,
    false,
    1,
  );

  // --- N° de cycle (jamais tronqué) + nom stérilisateur (wrap) ---
  const metaPreferred = Math.max(3.5, minSide * 0.055);
  const cyclePrefix = `Cycle n° ${label.cycleNumber}`;
  const metaSize = fitFontSize(
    cyclePrefix,
    fonts.regular,
    metaPreferred,
    contentWidth,
    2.8,
  );
  y -= 2;
  if (y - metaSize > bottomLimit) {
    page.drawText(cyclePrefix, {
      x: margin,
      y: y - metaSize,
      size: metaSize,
      font: fonts.regular,
      color: INK,
    });
    y -= metaSize + 1;

    const sterMaxLines = y - bottomLimit > metaSize * 2.5 ? 2 : 1;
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
      false,
      1,
    );
  }

  // --- Date de stérilisation (jamais tronquée) ---
  const dateLine = `Stérilisé le ${formatDateFrPdf(label.cycleDate)}`;
  const dateSize = fitFontSize(dateLine, fonts.regular, metaPreferred, contentWidth, 2.6);
  const dateLines =
    fonts.regular.widthOfTextAtSize(dateLine, dateSize) <= contentWidth
      ? [dateLine]
      : wrapTextToLines(dateLine, fonts.regular, dateSize, contentWidth);
  if (y - dateSize > bottomLimit) {
    y -= 1;
    drawLines(
      page,
      dateLines,
      margin,
      y - dateSize,
      dateSize,
      fonts.regular,
      contentWidth,
      false,
      1,
    );
  }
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
