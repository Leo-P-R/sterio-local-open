/**
 * Tests unitaires — génération PNG des codes sur étiquette (étape B).
 *
 * Vérifie pour chaque symbologie (QR, Data Matrix, Code 128) qu’un PNG
 * valide est produit à partir d’un identifiant unique réaliste.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { LabelCodeType } from '@sterio/shared';

import { generateLabelCodePng } from './label-code.js';

/** Identifiant unique de test (format PRD §7.1). */
const TEST_PAYLOAD = '20260729-S01-158-04';

/** Dimensions cibles proches de l’usage étiquette (qrPixels ≈ qrSize × 4). */
const TEST_PIXEL_WIDTH = 120;
const TEST_PIXEL_HEIGHT = 120;

/** En-tête binaire d’un fichier PNG. */
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47] as const;

/** Taille minimale attendue pour un PNG non vide et scannable. */
const MIN_PNG_BYTES = 50;

/**
 * Vérifie la signature magique et une taille raisonnable du buffer PNG.
 */
function assertValidPng(bytes: Uint8Array): void {
  assert.ok(bytes.length > MIN_PNG_BYTES, `PNG trop petit (${bytes.length} octets)`);
  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    assert.equal(bytes[i], PNG_MAGIC[i], `octet ${i} invalide pour un PNG`);
  }
}

const CODE_TYPES: LabelCodeType[] = ['qr', 'datamatrix', 'code128'];

describe('generateLabelCodePng', () => {
  for (const type of CODE_TYPES) {
    it(`produit un PNG valide pour le type « ${type} »`, async () => {
      const png = await generateLabelCodePng({
        type,
        payload: TEST_PAYLOAD,
        pixelWidth: TEST_PIXEL_WIDTH,
        pixelHeight: TEST_PIXEL_HEIGHT,
      });

      assert.ok(png instanceof Uint8Array);
      assert.ok(png.length > 0, 'le PNG ne doit pas être vide');
      assertValidPng(png);
    });
  }

  it('génère un Code 128 en bande avec une hauteur cible différente de la largeur', async () => {
    const png = await generateLabelCodePng({
      type: 'code128',
      payload: TEST_PAYLOAD,
      pixelWidth: 200,
      pixelHeight: 48,
    });

    assertValidPng(png);
  });
});
