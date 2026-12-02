/**
 * Mise en page d’une étiquette conforme — calcul seul.
 *
 * Reprend exactement l’empilement historique : marge, symbole, identifiant,
 * nom, DLU, puis le couple numéro de cycle + stérilisateur (une seule
 * condition), puis la date (condition séparée). Le dessin lit ce résultat
 * et ne recalcule pas les positions.
 *
 * Priorité de lisibilité (dès 20×30 mm) :
 * - identifiant et DLU : réduction de police + retour à la ligne, jamais tronqués ;
 * - n° de cycle et date : jamais tronqués ;
 * - noms longs : plusieurs lignes, ellipse seulement en dernier recours.
 */

import { PDFDocument } from 'pdf-lib';
import type { LabelCodeType, LabelLayout, LabelLayoutBlockId } from '@sterio/shared';

import { embedPdfFonts } from './fonts.js';
import {
  fitFontSize,
  formatDateFrPdf,
  mmToPt,
  truncateToWidth,
  wrapTextToLines,
  wrapUniqueId,
  type MeasurableFont,
} from './units.js';

/** Tolérance d’arrondi pour dire qu’un tracé tient dans la page. */
const PAGE_FIT_EPSILON = 0.01;

/** Contenu figé d’une étiquette conforme (données déjà gelées au cycle). */
export interface ConformLabelContent {
  uniqueId: string;
  deviceName: string;
  dluDate: string;
  cycleNumber: number;
  sterilizerName: string;
  cycleDate: string;
}

/**
 * Exemple affiché dans les paramètres et servi par la route d’aperçu.
 * Aucune lecture en base : le cabinet n’y contribue pas.
 */
export const PREVIEW_LABEL_CONTENT: ConformLabelContent = {
  uniqueId: '20260729-S01-158-01',
  deviceName: 'Pince mosquito',
  dluDate: '2026-10-27',
  cycleNumber: 158,
  sterilizerName: 'Autoclave 1',
  cycleDate: '2026-07-29',
};

/** Polices mesurables (pdf-lib ou substitut). */
export interface LabelMeasureFonts {
  regular: MeasurableFont;
  bold: MeasurableFont;
}

/** Un passage de `drawText` : `y` est la ligne de base. */
export interface LabelTextRun {
  text: string;
  x: number;
  y: number;
  size: number;
  width: number;
  font: 'regular' | 'bold';
}

/** Rectangle du symbole, dans le repère pdf-lib (`y` = bas de l’image). */
export interface LabelImagePlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
}

/** Bloc calculé, avec le détail nécessaire au dessin. */
export interface LabelDrawBlock {
  id: LabelLayoutBlockId;
  lines: string[];
  visible: boolean;
  insidePage: boolean;
  runs: LabelTextRun[];
  image?: LabelImagePlacement;
}

/** Page d’étiquette entièrement décidée avant le premier trait. */
export interface ComputedLabelPage {
  blocks: LabelDrawBlock[];
}

/**
 * Indique si le type de code produit un symbole carré (QR, Data Matrix).
 */
function isSquareCodeType(type: LabelCodeType): boolean {
  return type === 'qr' || type === 'datamatrix';
}

/**
 * Calcule les dimensions d’affichage (pt) et de rasterisation (px) du symbole.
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
 * Enregistre des lignes comme le ferait le dessin centré ou aligné à gauche.
 * `baselineY` est la ligne de base de la première ligne. Le curseur descend
 * de `size + lineGap` après chaque ligne, y compris la dernière.
 */
function placeLines(
  lines: string[],
  x: number,
  baselineY: number,
  size: number,
  font: MeasurableFont,
  fontKind: 'regular' | 'bold',
  contentWidth: number,
  centered: boolean,
  lineGap: number,
): { runs: LabelTextRun[]; nextY: number } {
  const runs: LabelTextRun[] = [];
  let cursorY = baselineY;
  for (const line of lines) {
    const width = font.widthOfTextAtSize(line, size);
    const drawX = centered ? x + (contentWidth - width) / 2 : x;
    runs.push({
      text: line,
      x: drawX,
      y: cursorY,
      size,
      width,
      font: fontKind,
    });
    cursorY -= size + lineGap;
  }
  return { runs, nextY: cursorY };
}

/**
 * Wrappe un libellé long ; ellipse uniquement en dernier recours
 * si le budget de lignes est dépassé (noms dispositif / stérilisateur).
 */
export function wrapNameWithBudget(
  text: string,
  font: MeasurableFont,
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

/** Bloc sauté : rien n’est dessiné, donc rien n’est dans la page. */
function hiddenBlock(id: LabelLayoutBlockId): LabelDrawBlock {
  return {
    id,
    lines: [],
    visible: false,
    insidePage: false,
    runs: [],
  };
}

/** Un run tient dans la page, tolérance comprise (débordement d’arrondi). */
function runInsidePage(run: LabelTextRun, pageWidth: number, pageHeight: number): boolean {
  return (
    run.x >= -PAGE_FIT_EPSILON &&
    run.y >= -PAGE_FIT_EPSILON &&
    run.x + run.width <= pageWidth + PAGE_FIT_EPSILON &&
    run.y + run.size <= pageHeight + PAGE_FIT_EPSILON
  );
}

/** Le rectangle du symbole tient dans la page avec la même tolérance. */
function imageInsidePage(
  image: LabelImagePlacement,
  pageWidth: number,
  pageHeight: number,
): boolean {
  return (
    image.x >= -PAGE_FIT_EPSILON &&
    image.y >= -PAGE_FIT_EPSILON &&
    image.x + image.width <= pageWidth + PAGE_FIT_EPSILON &&
    image.y + image.height <= pageHeight + PAGE_FIT_EPSILON
  );
}

/**
 * Bloc texte dessiné. `insidePage` n’est vrai que si chaque run tient dans la page.
 */
function textBlock(
  id: LabelLayoutBlockId,
  lines: string[],
  runs: LabelTextRun[],
  pageWidth: number,
  pageHeight: number,
): LabelDrawBlock {
  const insidePage =
    runs.length > 0 && runs.every((run) => runInsidePage(run, pageWidth, pageHeight));
  return {
    id,
    lines,
    visible: true,
    insidePage,
    runs,
  };
}

/**
 * Décide la mise en page d’une étiquette conforme.
 * Les polices servent uniquement à mesurer ; aucun trait n’est posé ici.
 */
export function computeLabelPageLayout(
  fonts: LabelMeasureFonts,
  label: ConformLabelContent,
  widthPt: number,
  heightPt: number,
  labelCodeType: LabelCodeType,
): ComputedLabelPage {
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

  const image: LabelImagePlacement = {
    x: margin + (contentWidth - codeWidthPt) / 2,
    y: heightPt - margin - codeHeightPt,
    width: codeWidthPt,
    height: codeHeightPt,
    pixelWidth,
    pixelHeight,
  };

  const blocks: LabelDrawBlock[] = [
    {
      id: 'code',
      lines: [],
      visible: true,
      insidePage: imageInsidePage(image, widthPt, heightPt),
      runs: [],
      image,
    },
  ];

  let y = image.y;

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
  const placedId = placeLines(
    idLines,
    margin,
    y - idSize,
    idSize,
    fonts.regular,
    'regular',
    contentWidth,
    true,
    1,
  );
  y = placedId.nextY;
  blocks.push(textBlock('uniqueId', idLines, placedId.runs, widthPt, heightPt));

  // --- Nom du dispositif (wrap, ellipse en dernier recours) ---
  const namePreferred = Math.max(4.5, minSide * 0.075);
  const nameSize = Math.min(
    namePreferred,
    fitFontSize(
      label.deviceName.split(/\s+/)[0] ?? label.deviceName,
      fonts.bold,
      namePreferred,
      contentWidth,
      3.5,
    ),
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
  const placedName = placeLines(
    nameLines,
    margin,
    y - nameSize,
    nameSize,
    fonts.bold,
    'bold',
    contentWidth,
    false,
    1,
  );
  y = placedName.nextY;
  blocks.push(textBlock('deviceName', nameLines, placedName.runs, widthPt, heightPt));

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
  const placedDlu = placeLines(
    dluLines,
    margin,
    y - dluSize,
    dluSize,
    fonts.bold,
    'bold',
    contentWidth,
    false,
    1,
  );
  y = placedDlu.nextY;
  blocks.push(textBlock('dlu', dluLines, placedDlu.runs, widthPt, heightPt));

  // --- N° de cycle (jamais tronqué) + nom stérilisateur (wrap) ---
  // Les deux partagent la même condition : si le numéro ne tient pas, le nom non plus.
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
    const cycleBaseline = y - metaSize;
    const cycleRun: LabelTextRun = {
      text: cyclePrefix,
      x: margin,
      y: cycleBaseline,
      size: metaSize,
      width: fonts.regular.widthOfTextAtSize(cyclePrefix, metaSize),
      font: 'regular',
    };
    blocks.push(textBlock('cycleNumber', [cyclePrefix], [cycleRun], widthPt, heightPt));
    y -= metaSize + 1;

    const sterMaxLines = y - bottomLimit > metaSize * 2.5 ? 2 : 1;
    const sterLines = wrapNameWithBudget(
      label.sterilizerName,
      fonts.regular,
      metaSize,
      contentWidth,
      sterMaxLines,
    );
    const placedSter = placeLines(
      sterLines,
      margin,
      y - metaSize,
      metaSize,
      fonts.regular,
      'regular',
      contentWidth,
      false,
      1,
    );
    y = placedSter.nextY;
    blocks.push(textBlock('sterilizer', sterLines, placedSter.runs, widthPt, heightPt));
  } else {
    blocks.push(hiddenBlock('cycleNumber'));
    blocks.push(hiddenBlock('sterilizer'));
  }

  // --- Date de stérilisation (jamais tronquée), condition indépendante ---
  const dateLine = `Stérilisé le ${formatDateFrPdf(label.cycleDate)}`;
  const dateSize = fitFontSize(dateLine, fonts.regular, metaPreferred, contentWidth, 2.6);
  const dateLines =
    fonts.regular.widthOfTextAtSize(dateLine, dateSize) <= contentWidth
      ? [dateLine]
      : wrapTextToLines(dateLine, fonts.regular, dateSize, contentWidth);
  if (y - dateSize > bottomLimit) {
    y -= 1;
    const placedDate = placeLines(
      dateLines,
      margin,
      y - dateSize,
      dateSize,
      fonts.regular,
      'regular',
      contentWidth,
      false,
      1,
    );
    blocks.push(textBlock('sterilizedOn', dateLines, placedDate.runs, widthPt, heightPt));
  } else {
    blocks.push(hiddenBlock('sterilizedOn'));
  }

  return { blocks };
}

/**
 * Projection publique : mêmes décisions, sans positions ni tailles.
 */
export function projectLabelLayout(
  computed: ComputedLabelPage,
  widthMm: number,
  heightMm: number,
  codeType: LabelCodeType,
): LabelLayout {
  return {
    widthMm,
    heightMm,
    codeType,
    blocks: computed.blocks.map((block) => ({
      id: block.id,
      lines: block.lines,
      visible: block.visible,
      insidePage: block.insidePage,
    })),
  };
}

/**
 * Mesure une étiquette conforme et retourne la mise en page publique.
 * Les polices sont celles du PDF, pour que l’aperçu et le fichier concordent.
 */
export async function buildLabelLayout(
  content: ConformLabelContent,
  widthMm: number,
  heightMm: number,
  codeType: LabelCodeType,
): Promise<LabelLayout> {
  const doc = await PDFDocument.create();
  const fonts = await embedPdfFonts(doc);
  const computed = computeLabelPageLayout(
    fonts,
    content,
    mmToPt(widthMm),
    mmToPt(heightMm),
    codeType,
  );
  return projectLabelLayout(computed, widthMm, heightMm, codeType);
}
