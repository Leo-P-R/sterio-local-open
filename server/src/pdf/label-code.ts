/**
 * Génération unifiée des images PNG de codes sur étiquette (PRD §6.6, §7.1).
 *
 * Ce module est indépendant du pipeline PDF (`labels.ts`) : il produit un PNG
 * scannable à partir du type de symbologie choisi dans les paramètres et de
 * l’identifiant unique de l’exemplaire (seul contenu encodé).
 *
 * Types supportés :
 * - `qr` — QR Code (bibliothèque `qrcode`, logique historique Stério) ;
 * - `datamatrix` — Data Matrix (bwip-js) ;
 * - `code128` — Code 128 Auto (bwip-js).
 */

import QRCode from 'qrcode';
import { toBuffer } from 'bwip-js';
import type { LabelCodeType } from '@sterio/shared';

import { AppError } from '../errors.js';

/** Paramètres d’entrée pour la génération d’un PNG de code étiquette. */
export interface GenerateLabelCodeOptions {
  type: LabelCodeType;
  /** Texte encodé : identifiant unique seul (PRD §7.1). */
  payload: string;
  /** Largeur cible en pixels. */
  pixelWidth: number;
  /** Hauteur cible en pixels (carré pour qr/datamatrix ; bande pour code128). */
  pixelHeight: number;
}

/** Signature PNG : octet 0x89 suivi de « PNG ». */
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47] as const;

/**
 * Libellé français du type de code, pour les messages d’erreur utilisateur.
 */
const CODE_TYPE_LABELS: Record<LabelCodeType, string> = {
  qr: 'QR Code',
  datamatrix: 'Data Matrix',
  code128: 'Code 128 Auto',
};

/**
 * Calcule un facteur d’échelle bwip-js raisonnable pour approcher la taille
 * cible en pixels. Le PDF final redimensionne l’image à l’affichage si besoin.
 */
function computeBwipScale(targetPixels: number): number {
  const safeTarget = Math.max(24, targetPixels);
  return Math.max(2, Math.min(12, Math.round(safeTarget / 10)));
}

/**
 * Convertit une hauteur cible en pixels vers les millimètres attendus par bwip
 * pour la hauteur des barres d’un code linéaire (≈ 96 dpi).
 */
function pixelsToBarHeightMm(pixelHeight: number): number {
  const mm = pixelHeight / 3.78;
  return Math.max(4, Math.min(30, Math.round(mm * 10) / 10));
}

/**
 * Génère un QR Code PNG (même réglages que l’historique `generateQrPng`).
 * Le symbole est carré : on prend le minimum des deux dimensions cibles.
 */
async function generateQrPng(
  payload: string,
  pixelWidth: number,
  pixelHeight: number,
): Promise<Uint8Array> {
  const pixelSize = Math.min(pixelWidth, pixelHeight) || pixelWidth;

  const dataUrl = await QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: pixelSize,
    color: { dark: '#000000', light: '#FFFFFF' },
  });

  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  return Uint8Array.from(Buffer.from(base64, 'base64'));
}

/**
 * Génère un Data Matrix PNG via bwip-js (carré, fond blanc, encre noire).
 */
async function generateDatamatrixPng(
  payload: string,
  pixelWidth: number,
  pixelHeight: number,
): Promise<Uint8Array> {
  const target = Math.min(pixelWidth, pixelHeight) || pixelWidth;
  const scale = computeBwipScale(target);

  const buffer = await toBuffer({
    bcid: 'datamatrix',
    text: payload,
    scale,
    includetext: false,
    backgroundcolor: 'FFFFFF',
    barcolor: '000000',
  });

  return new Uint8Array(buffer);
}

/**
 * Génère un Code 128 Auto PNG via bwip-js (bande horizontale, sans légende).
 */
async function generateCode128Png(
  payload: string,
  pixelWidth: number,
  pixelHeight: number,
): Promise<Uint8Array> {
  const scale = computeBwipScale(pixelWidth);
  const heightMm = pixelsToBarHeightMm(pixelHeight);

  const buffer = await toBuffer({
    bcid: 'code128',
    text: payload,
    scale,
    height: heightMm,
    includetext: false,
    backgroundcolor: 'FFFFFF',
    barcolor: '000000',
  });

  return new Uint8Array(buffer);
}

/**
 * Relève une erreur bwip ou interne en message français exploitable.
 */
function rethrowAsLabelCodeError(error: unknown, type: LabelCodeType): never {
  const detail =
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'erreur inconnue';
  throw new AppError(
    `Impossible de générer le ${CODE_TYPE_LABELS[type]} : ${detail}`,
    500,
    'LABEL_CODE_GENERATION_ERROR',
  );
}

/**
 * Vérifie que le buffer ressemble à un PNG valide (en-tête et taille minimale).
 * Utilisé en interne pour détecter tôt une sortie bwip défectueuse.
 */
function assertValidPng(bytes: Uint8Array): void {
  if (bytes.length < 50) {
    throw new AppError(
      'La génération du code a produit une image trop petite pour être valide.',
      500,
      'LABEL_CODE_GENERATION_ERROR',
    );
  }

  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC[i]) {
      throw new AppError(
        'La génération du code n’a pas produit un fichier PNG valide.',
        500,
        'LABEL_CODE_GENERATION_ERROR',
      );
    }
  }
}

/**
 * Produit un PNG scannable pour l’identifiant unique selon le type de symbologie.
 *
 * @param options - type, payload et dimensions cibles en pixels
 * @returns octets PNG prêts à être embarqués dans un PDF ou servis en binaire
 */
export async function generateLabelCodePng(
  options: GenerateLabelCodeOptions,
): Promise<Uint8Array> {
  const { type, payload, pixelWidth, pixelHeight } = options;

  if (!payload.trim()) {
    throw new AppError(
      'L’identifiant unique à encoder est vide.',
      400,
      'LABEL_CODE_GENERATION_ERROR',
    );
  }

  if (pixelWidth <= 0 || pixelHeight <= 0) {
    throw new AppError(
      'Les dimensions cibles du code doivent être strictement positives.',
      400,
      'LABEL_CODE_GENERATION_ERROR',
    );
  }

  let png: Uint8Array;

  try {
    switch (type) {
      case 'qr':
        png = await generateQrPng(payload, pixelWidth, pixelHeight);
        break;
      case 'datamatrix':
        png = await generateDatamatrixPng(payload, pixelWidth, pixelHeight);
        break;
      case 'code128':
        png = await generateCode128Png(payload, pixelWidth, pixelHeight);
        break;
      default: {
        const _exhaustive: never = type;
        throw new AppError(
          `Type de code non pris en charge : ${String(_exhaustive)}`,
          400,
          'LABEL_CODE_GENERATION_ERROR',
        );
      }
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    rethrowAsLabelCodeError(error, type);
  }

  assertValidPng(png);
  return png;
}
