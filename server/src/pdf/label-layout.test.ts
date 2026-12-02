/**
 * Grille de mises en page d’étiquettes conformes.
 *
 * Pour chaque taille autorisée et chaque type de code, le calcul, la route
 * et le PDF décrivent les mêmes blocs. Le symbole, l’identifiant, le nom
 * et la DLU doivent être dessinés et tenir dans la page.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  validateLabelDimensionsMm,
  type LabelCodeType,
  type LabelLayout,
  type LabelLayoutBlock,
  type LabelLayoutBlockId,
} from '@sterio/shared';

import { buildApp } from '../app.js';
import { mountTestDatabase, unmountTestDatabase } from '../db/index.js';
import { createTestDb } from '../db/test-db.js';
import { embedPdfFonts } from './fonts.js';
import {
  computeLabelPageLayout,
  PREVIEW_LABEL_CONTENT,
  projectLabelLayout,
  type ConformLabelContent,
  type LabelTextRun,
} from './label-layout.js';
import { renderConformLabelPdf } from './labels.js';
import { formatDateFrPdf, mmToPt } from './units.js';

/** Petit côté parcouru par la grille (mm). */
const SHORT_SIDES_MM = [20, 25, 32, 40, 57, 75, 100] as const;

/** Grand côté parcouru par la grille (mm). */
const LONG_SIDES_MM = [30, 40, 57, 75, 100, 125, 150] as const;

const CODE_TYPES = ['qr', 'datamatrix', 'code128'] as const satisfies readonly LabelCodeType[];

/** Blocs qui doivent toujours être dessinés et contenus dans la page. */
const GUARANTEED_IDS = ['code', 'uniqueId', 'deviceName', 'dlu'] as const satisfies readonly LabelLayoutBlockId[];

/** Ordre stable des blocs, du symbole vers la date. */
const BLOCK_ORDER: readonly LabelLayoutBlockId[] = [
  'code',
  'uniqueId',
  'deviceName',
  'dlu',
  'cycleNumber',
  'sterilizer',
  'sterilizedOn',
];

/** Contenu long : le nom et le stérilisateur poussent le retour à la ligne. */
const CONSTRAINT_LABEL_CONTENT: ConformLabelContent = {
  uniqueId: '20260729-S01-158-01',
  deviceName: 'Contre-angle bague rouge',
  dluDate: '2026-10-27',
  cycleNumber: 158,
  sterilizerName: 'Autoclave Principal Cabinet Dentaire Nord',
  cycleDate: '2026-07-29',
};

/** Couple largeur × hauteur retenu par les garde-fous, deux sens si le rectangle n’est pas carré. */
function gridSizes(): Array<{ widthMm: number; heightMm: number }> {
  const sizes: Array<{ widthMm: number; heightMm: number }> = [];
  for (const shortSide of SHORT_SIDES_MM) {
    for (const longSide of LONG_SIDES_MM) {
      if (shortSide > longSide) {
        continue;
      }
      if (!validateLabelDimensionsMm(shortSide, longSide).ok) {
        continue;
      }
      sizes.push({ widthMm: shortSide, heightMm: longSide });
      if (shortSide !== longSide) {
        sizes.push({ widthMm: longSide, heightMm: shortSide });
      }
    }
  }
  return sizes;
}

/**
 * Extrait tout le texte d’un PDF via pdfjs.
 * Copie les octets : pdfjs peut détacher l’ArrayBuffer source.
 */
async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const data = bytes.slice();
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  try {
    const parts: string[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      parts.push(
        content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' '),
      );
    }
    return parts.join('\n');
  } finally {
    await doc.destroy();
  }
}

/** Au moins une image embarquée (le symbole de l’étiquette). */
async function pageHasEmbeddedImage(bytes: Uint8Array): Promise<boolean> {
  const doc = await PDFDocument.load(bytes.slice());
  const page = doc.getPage(0);
  const resources = page.node.Resources();
  if (!resources) {
    return false;
  }
  const xObjects = resources.lookup(PDFName.of('XObject'), PDFDict);
  return xObjects !== undefined && xObjects.entries().length > 0;
}

function blockById(layout: LabelLayout, id: LabelLayoutBlockId): LabelLayoutBlock {
  const block = layout.blocks.find((candidate) => candidate.id === id);
  assert.ok(block, `Bloc manquant : ${id}`);
  return block;
}

/**
 * Textes des autres blocs. Sert à ne pas exiger l’absence d’une chaîne
 * qui peut légitimement venir d’un bloc encore affiché.
 */
function textsOfOtherBlocks(
  content: ConformLabelContent,
  except: LabelLayoutBlockId,
): string[] {
  const texts: string[] = [];
  if (except !== 'uniqueId') {
    texts.push(content.uniqueId);
  }
  if (except !== 'deviceName') {
    texts.push(content.deviceName);
  }
  if (except !== 'dlu') {
    texts.push(`DLU ${formatDateFrPdf(content.dluDate)}`);
  }
  if (except !== 'cycleNumber') {
    texts.push(`Cycle n° ${content.cycleNumber}`);
  }
  if (except !== 'sterilizer') {
    texts.push(content.sterilizerName);
  }
  if (except !== 'sterilizedOn') {
    texts.push(`Stérilisé le ${formatDateFrPdf(content.cycleDate)}`);
  }
  return texts;
}

/** Refuse l’absence seulement quand la chaîne n’appartient qu’au bloc masqué. */
function assertHiddenTextAbsent(
  pdfText: string,
  needle: string,
  content: ConformLabelContent,
  except: LabelLayoutBlockId,
  label: string,
): void {
  const appearsElsewhere = textsOfOtherBlocks(content, except).some((text) =>
    text.includes(needle),
  );
  if (appearsElsewhere) {
    return;
  }
  assert.equal(
    pdfText.includes(needle),
    false,
    `${label} : « ${needle} » est dans le PDF alors que le bloc est masqué.\n${pdfText}`,
  );
}

/**
 * pdfjs écarte un glyphe dont la ligne de base sort de la page.
 * Une ligne dessinée mais hors page reste visible : on ne l’exige dans
 * le texte extrait que si elle tient dans la page.
 */
function runInsidePage(run: LabelTextRun, pageWidth: number, pageHeight: number): boolean {
  return (
    run.x >= -0.01 &&
    run.y >= -0.01 &&
    run.x + run.width <= pageWidth + 0.01 &&
    run.y + run.size <= pageHeight + 0.01
  );
}

/**
 * Le PDF contient chaque ligne visible qui tient dans la page, pas la ligne
 * distinctive d’un bloc masqué, et une image. Les quatre blocs garantis sont notés à part.
 */
async function assertPdfMatchesLayout(
  content: ConformLabelContent,
  layout: LabelLayout,
  runsById: Map<LabelLayoutBlockId, LabelTextRun[]>,
  label: string,
  guaranteedFailures: string[],
): Promise<void> {
  const bytes = await renderConformLabelPdf(
    content,
    layout.widthMm,
    layout.heightMm,
    layout.codeType,
  );
  const pdfText = await extractPdfText(bytes);
  const pageWidth = mmToPt(layout.widthMm);
  const pageHeight = mmToPt(layout.heightMm);

  for (const block of layout.blocks) {
    if (block.id === 'code' || !block.visible) {
      continue;
    }
    const runs = runsById.get(block.id) ?? [];
    for (const run of runs) {
      if (!runInsidePage(run, pageWidth, pageHeight)) {
        continue;
      }
      assert.ok(
        pdfText.includes(run.text),
        `${label} : ligne visible absente du PDF « ${run.text} ».\n${pdfText}`,
      );
    }
  }

  if (!blockById(layout, 'cycleNumber').visible) {
    assertHiddenTextAbsent(pdfText, 'Cycle n°', content, 'cycleNumber', label);
  }
  if (!blockById(layout, 'sterilizer').visible) {
    assertHiddenTextAbsent(pdfText, content.sterilizerName, content, 'sterilizer', label);
  }
  if (!blockById(layout, 'sterilizedOn').visible) {
    assertHiddenTextAbsent(pdfText, 'Stérilisé le', content, 'sterilizedOn', label);
  }

  assert.equal(await pageHasEmbeddedImage(bytes), true, `${label} : image absente`);

  for (const id of GUARANTEED_IDS) {
    const block = blockById(layout, id);
    if (!block.visible) {
      guaranteedFailures.push(`${layout.widthMm}×${layout.heightMm} ${layout.codeType} ${id} visible`);
    } else if (!block.insidePage) {
      guaranteedFailures.push(
        `${layout.widthMm}×${layout.heightMm} ${layout.codeType} ${id} insidePage`,
      );
    }
  }
}

function assertPublicShape(layout: LabelLayout): void {
  assert.deepEqual(
    Object.keys(layout).sort(),
    ['blocks', 'codeType', 'heightMm', 'widthMm'],
  );
  assert.deepEqual(
    layout.blocks.map((block) => block.id),
    [...BLOCK_ORDER],
  );
  for (const block of layout.blocks) {
    assert.deepEqual(Object.keys(block).sort(), ['id', 'insidePage', 'lines', 'visible']);
  }
}

describe('mise en page des étiquettes', () => {
  it('valide la query, puis aligne route, calcul et PDF sur la grille', async () => {
    const { db } = await createTestDb();
    mountTestDatabase(db);
    const app = await buildApp();
    const measureDoc = await PDFDocument.create();
    const measureFonts = await embedPdfFonts(measureDoc);
    const guaranteedFailures: string[] = [];

    try {
      const missingWidth = await app.inject({
        method: 'GET',
        url: '/api/settings/label-layout?heightMm=30&codeType=qr',
      });
      assert.equal(missingWidth.statusCode, 400);
      assert.equal(
        missingWidth.json().error.message,
        'La largeur doit être un nombre entier de millimètres.',
      );

      const missingHeight = await app.inject({
        method: 'GET',
        url: '/api/settings/label-layout?widthMm=20&codeType=qr',
      });
      assert.equal(missingHeight.statusCode, 400);
      assert.equal(
        missingHeight.json().error.message,
        'La hauteur doit être un nombre entier de millimètres.',
      );

      const missingCode = await app.inject({
        method: 'GET',
        url: '/api/settings/label-layout?widthMm=20&heightMm=30',
      });
      assert.equal(missingCode.statusCode, 400);
      assert.equal(missingCode.json().error.message, 'Le type de code est invalide.');

      const decimalWidth = await app.inject({
        method: 'GET',
        url: '/api/settings/label-layout?widthMm=20.5&heightMm=30&codeType=qr',
      });
      assert.equal(decimalWidth.statusCode, 400);
      assert.equal(
        decimalWidth.json().error.message,
        'La largeur doit être un nombre entier de millimètres.',
      );

      const tooSmall = await app.inject({
        method: 'GET',
        url: '/api/settings/label-layout?widthMm=10&heightMm=30&codeType=qr',
      });
      const tooSmallCheck = validateLabelDimensionsMm(10, 30);
      assert.equal(tooSmallCheck.ok, false);
      assert.equal(tooSmall.statusCode, 400);
      if (!tooSmallCheck.ok) {
        assert.equal(tooSmall.json().error.message, tooSmallCheck.message);
      }

      const badCode = await app.inject({
        method: 'GET',
        url: '/api/settings/label-layout?widthMm=20&heightMm=30&codeType=ean',
      });
      assert.equal(badCode.statusCode, 400);
      assert.equal(badCode.json().error.message, 'Le type de code est invalide.');

      const ok = await app.inject({
        method: 'GET',
        url: '/api/settings/label-layout?widthMm=20&heightMm=30&codeType=qr',
      });
      assert.equal(ok.statusCode, 200);
      const okBody = ok.json() as LabelLayout;
      assertPublicShape(okBody);
      assert.equal(okBody.widthMm, 20);
      assert.equal(okBody.heightMm, 30);
      assert.equal(okBody.codeType, 'qr');

      const sizes = gridSizes();
      let cases = 0;
      for (const size of sizes) {
        for (const codeType of CODE_TYPES) {
          cases += 1;
          const label = `${size.widthMm}×${size.heightMm} ${codeType}`;
          const computed = computeLabelPageLayout(
            measureFonts,
            PREVIEW_LABEL_CONTENT,
            mmToPt(size.widthMm),
            mmToPt(size.heightMm),
            codeType,
          );
          const fromFunction = projectLabelLayout(
            computed,
            size.widthMm,
            size.heightMm,
            codeType,
          );

          const response = await app.inject({
            method: 'GET',
            url: `/api/settings/label-layout?widthMm=${size.widthMm}&heightMm=${size.heightMm}&codeType=${codeType}`,
          });
          assert.equal(response.statusCode, 200, `${label} → HTTP ${response.statusCode}`);
          const fromRoute = response.json() as LabelLayout;
          assertPublicShape(fromRoute);
          assert.deepEqual(fromRoute, fromFunction, `${label} : route et calcul divergent`);

          const runsById = new Map(
            computed.blocks.map((block) => [block.id, block.runs]),
          );
          await assertPdfMatchesLayout(
            PREVIEW_LABEL_CONTENT,
            fromFunction,
            runsById,
            label,
            guaranteedFailures,
          );
        }
      }

      assert.ok(cases > 0, 'La grille ne contient aucun cas.');
      assert.deepEqual(
        guaranteedFailures,
        [],
        `Blocs garantis hors page :\n${guaranteedFailures.join('\n')}`,
      );
    } finally {
      await app.close();
      await unmountTestDatabase();
    }
  });

  it('garde les quatre blocs dans la page pour un nom et un stérilisateur longs', async () => {
    const measureDoc = await PDFDocument.create();
    const measureFonts = await embedPdfFonts(measureDoc);
    const guaranteedFailures: string[] = [];

    for (const size of gridSizes()) {
      for (const codeType of CODE_TYPES) {
        const label = `${size.widthMm}×${size.heightMm} ${codeType} contrainte`;
        const computed = computeLabelPageLayout(
          measureFonts,
          CONSTRAINT_LABEL_CONTENT,
          mmToPt(size.widthMm),
          mmToPt(size.heightMm),
          codeType,
        );
        const layout = projectLabelLayout(
          computed,
          size.widthMm,
          size.heightMm,
          codeType,
        );
        const runsById = new Map(
          computed.blocks.map((block) => [block.id, block.runs]),
        );
        await assertPdfMatchesLayout(
          CONSTRAINT_LABEL_CONTENT,
          layout,
          runsById,
          label,
          guaranteedFailures,
        );
      }
    }

    assert.deepEqual(
      guaranteedFailures,
      [],
      `Blocs garantis hors page :\n${guaranteedFailures.join('\n')}`,
    );
  });
});
