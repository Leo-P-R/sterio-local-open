/**
 * Chargement des polices embarquées pour la génération PDF (accents français).
 *
 * Emplacement : `server/src/pdf/` (plan §1.2). DejaVu Sans en local (pas de CDN).
 */

import fs from 'node:fs';
import path from 'node:path';

import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont } from 'pdf-lib';

import { getPdfAssetsDir } from './assets.js';

/** Cache mémoire des octets de police (évite de relire le disque à chaque PDF). */
let regularBytes: Uint8Array | null = null;
let boldBytes: Uint8Array | null = null;
/** Dossier pour lequel le cache a été rempli. Un changement d'assets l'invalide. */
let cachedFontsDir: string | null = null;

/** Dossier des polices TTF, fourni par `configurePdfAssets`. */
function fontsDir(): string {
  const dir = path.join(getPdfAssetsDir(), 'fonts');
  if (cachedFontsDir !== dir) {
    cachedFontsDir = dir;
    regularBytes = null;
    boldBytes = null;
  }
  return dir;
}

/** Lit un fichier de police une seule fois pour le dossier courant. */
function readFont(filename: string): Uint8Array {
  const fullPath = path.join(fontsDir(), filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error(
      `Police PDF introuvable : ${fullPath}. Vérifiez server/assets/fonts/.`,
    );
  }
  return new Uint8Array(fs.readFileSync(fullPath));
}

/** Octets DejaVu Sans Regular. */
function getRegularBytes(): Uint8Array {
  fontsDir();
  if (!regularBytes) {
    regularBytes = readFont('DejaVuSans.ttf');
  }
  return regularBytes;
}

/** Octets DejaVu Sans Bold. */
function getBoldBytes(): Uint8Array {
  fontsDir();
  if (!boldBytes) {
    boldBytes = readFont('DejaVuSans-Bold.ttf');
  }
  return boldBytes;
}

/** Polices embarquées prêtes à dessiner du texte dans un PDFDocument. */
export interface EmbeddedPdfFonts {
  regular: PDFFont;
  bold: PDFFont;
}

/**
 * Enregistre fontkit sur le document et embarque Regular + Bold.
 * À appeler une fois par document PDF généré.
 */
export async function embedPdfFonts(doc: PDFDocument): Promise<EmbeddedPdfFonts> {
  doc.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all([
    doc.embedFont(getRegularBytes(), { subset: true }),
    doc.embedFont(getBoldBytes(), { subset: true }),
  ]);
  return { regular, bold };
}
