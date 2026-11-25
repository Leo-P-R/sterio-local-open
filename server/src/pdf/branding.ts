/**
 * Branding Stério pour les PDF documentaires A4 (rapports, dossiers).
 *
 * Aligné sur les tokens UI (`#10B77F`, textes `#172621` / `#5C7069`) :
 * bande émeraude en tête de page, logo + titre en en-tête de première page,
 * mention de fiabilité en pied de première page uniquement.
 * Les étiquettes thermiques restent hors périmètre (lisibilité / scan).
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  PDFDocument,
  rgb,
  type PDFImage,
  type PDFPage,
  type PDFFont,
} from 'pdf-lib';

import { getPdfAssetsDir } from './assets.js';
import type { EmbeddedPdfFonts } from './fonts.js';

/** Phrase de pied de première page (PRD §8). */
export const STERIO_PDF_TAGLINE =
  'Document généré par Stério — traçabilité fiabilisée';

/** A4 en points PDF (partagé avec report / dossier). */
export const A4_WIDTH = 595.28;
export const A4_HEIGHT = 841.89;
export const PAGE_MARGIN = 48;

/** Hauteur de la bande émeraude en haut de chaque page A4. */
export const ACCENT_BAND_HEIGHT = 4;

/** Hauteur du logo dans l’en-tête (carré). */
export const LOGO_SIZE_PT = 28;

/** Marge sous la bande avant le contenu. */
const BAND_CONTENT_GAP = 14;

/** Espacement logo → titre. */
const LOGO_TITLE_GAP = 12;

/** Cache des octets du logo (évite de relire le disque à chaque PDF). */
let logoBytes: Uint8Array | null = null;
/** Chemin pour lequel le cache a été rempli. */
let cachedLogoPath: string | null = null;

/** Marque PNG, dans le dossier fourni par `configurePdfAssets`. */
function logoPath(): string {
  const fullPath = path.join(getPdfAssetsDir(), 'sterio-mark.png');
  if (cachedLogoPath !== fullPath) {
    cachedLogoPath = fullPath;
    logoBytes = null;
  }
  return fullPath;
}

/**
 * Palette PDF alignée sur `client/src/theme/tokens.ts`.
 * Conversion hex → rgb 0–1 pour pdf-lib.
 */
export const pdfColors = {
  /** Accent émeraude `#10B77F`. */
  accent: rgb(16 / 255, 183 / 255, 127 / 255),
  /** Texte principal `#172621`. */
  ink: rgb(23 / 255, 38 / 255, 33 / 255),
  /** Texte secondaire `#5C7069`. */
  muted: rgb(92 / 255, 112 / 255, 105 / 255),
  /** Traits / séparateurs `#DAE7E0`. */
  line: rgb(218 / 255, 231 / 255, 224 / 255),
} as const;

/** Alias courts utilisés par report / dossier. */
export const INK = pdfColors.ink;
export const MUTED = pdfColors.muted;
export const LINE = pdfColors.line;
export const ACCENT = pdfColors.accent;

/** Lit le PNG du logo une seule fois. */
function getLogoBytes(): Uint8Array {
  const fullPath = logoPath();
  if (!logoBytes) {
    if (!fs.existsSync(fullPath)) {
      throw new Error(
        `Logo Stério introuvable : ${fullPath}. Vérifiez server/assets/sterio-mark.png.`,
      );
    }
    logoBytes = new Uint8Array(fs.readFileSync(fullPath));
  }
  return logoBytes;
}

/**
 * Embarque le logo Stério dans le document PDF.
 * À appeler une fois par document (réutiliser l’image sur chaque page si besoin).
 */
export async function embedSterioLogo(doc: PDFDocument): Promise<PDFImage> {
  return doc.embedPng(getLogoBytes());
}

/**
 * Dessine la fine bande émeraude en haut de page (toute largeur).
 * Appliquée à chaque page A4 pour une continuité visuelle discrète.
 */
export function drawAccentBand(page: PDFPage): void {
  const { width, height } = page.getSize();
  page.drawRectangle({
    x: 0,
    y: height - ACCENT_BAND_HEIGHT,
    width,
    height: ACCENT_BAND_HEIGHT,
    color: ACCENT,
  });
}

/**
 * Y de départ du contenu sous la bande d’accent (première ligne utile).
 */
export function contentTopY(pageHeight = A4_HEIGHT): number {
  return pageHeight - ACCENT_BAND_HEIGHT - BAND_CONTENT_GAP;
}

/**
 * En-tête de première page : logo à gauche + titre à droite.
 * Retourne le Y sous l’en-tête (prêt pour la suite du contenu).
 */
export function drawBrandedTitleHeader(
  page: PDFPage,
  fonts: EmbeddedPdfFonts,
  logo: PDFImage,
  title: string,
  titleSize = 18,
): number {
  drawAccentBand(page);

  const { height } = page.getSize();
  const top = contentTopY(height);
  // Aligne le bas du logo / de la ligne de titre.
  const logoY = top - LOGO_SIZE_PT;

  page.drawImage(logo, {
    x: PAGE_MARGIN,
    y: logoY,
    width: LOGO_SIZE_PT,
    height: LOGO_SIZE_PT,
  });

  // Centre vertical approximatif du titre par rapport au logo.
  const titleY = logoY + (LOGO_SIZE_PT - titleSize) / 2;
  page.drawText(title, {
    x: PAGE_MARGIN + LOGO_SIZE_PT + LOGO_TITLE_GAP,
    y: titleY,
    size: titleSize,
    font: fonts.bold,
    color: ACCENT,
  });

  // Trait sous l’en-tête.
  const lineY = logoY - 10;
  page.drawLine({
    start: { x: PAGE_MARGIN, y: lineY },
    end: { x: A4_WIDTH - PAGE_MARGIN, y: lineY },
    thickness: 0.8,
    color: ACCENT,
  });

  return lineY - 16;
}

/**
 * Pied de première page uniquement : mention Stério discrète, centrée.
 */
export function drawBrandFooter(
  page: PDFPage,
  font: PDFFont,
  tagline: string = STERIO_PDF_TAGLINE,
): void {
  const size = 8;
  const width = font.widthOfTextAtSize(tagline, size);
  const x = (A4_WIDTH - width) / 2;
  const y = PAGE_MARGIN / 2 + 4;
  page.drawText(tagline, {
    x,
    y,
    size,
    font,
    color: MUTED,
  });
}

/**
 * Prépare une nouvelle page de suite (bande accent, sans logo ni phrase).
 * Retourne la page et le Y de départ du contenu.
 */
export function startContinuationPage(doc: PDFDocument): {
  page: PDFPage;
  y: number;
} {
  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  drawAccentBand(page);
  return { page, y: contentTopY(A4_HEIGHT) };
}
