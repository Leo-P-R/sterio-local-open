/**
 * Tests unitaires — génération PDF étiquettes et rapport (jalon M4).
 *
 * Vérifie : nombre de pages = exemplaires, dimensions settings (32×57 et 20×30),
 * pagination du rapport (101 exemplaires, aucun identifiant perdu),
 * étiquettes 20×30 avec noms longs → identifiant et DLU complets,
 * étiquette unique de cycle de test (texte, sans image),
 * rapport de test sans section checklist.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { LABEL_MIN_LONG_SIDE_MM, LABEL_MIN_SHORT_SIDE_MM, type LabelCodeType } from '@sterio/shared';

import { createTestDb } from '../db/test-db.js';
import { devices, operators, settings, sterilizers } from '../db/schema.js';
import { AppError } from '../errors.js';
import { createCycle } from '../services/cycles.js';
import { generateLabelsPdf } from './labels.js';
import { generateReportPdf } from './report.js';
import { formatDateFrPdf, mmToPt } from './units.js';

/** Tolérance sur les dimensions de page (arrondis flottants). */
const PAGE_SIZE_EPSILON = 0.15;

/**
 * Extrait tout le texte d’un PDF via pdfjs (comme lors de la vérif manuelle M4).
 * Copie les octets : pdfjs peut détacher l’ArrayBuffer source.
 */
async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const data = bytes.slice();
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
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
}

/** Nombre de pages via pdf-lib (sur une copie des octets). */
async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes.slice());
  return doc.getPageCount();
}

/**
 * Vérifie qu’au moins une image est embarquée sur la première page
 * (symbole QR / Data Matrix / Code 128).
 */
async function firstPageHasEmbeddedImage(bytes: Uint8Array): Promise<boolean> {
  const doc = await PDFDocument.load(bytes.slice());
  const page = doc.getPage(0);
  const resources = page.node.Resources();
  if (!resources) {
    return false;
  }
  const xObjects = resources.lookup(PDFName.of('XObject'), PDFDict);
  return xObjects !== undefined && xObjects.entries().length > 0;
}

/** Prépare un catalogue minimal pour les scénarios PDF. */
async function seedPdfCatalog(
  db: Awaited<ReturnType<typeof createTestDb>>['db'],
  userId: number,
  options?: {
    deviceName?: string;
    sterilizerName?: string;
    labelWidthMm?: number;
    labelHeightMm?: number;
    labelCodeType?: LabelCodeType;
  },
) {
  if (
    options?.labelWidthMm !== undefined ||
    options?.labelHeightMm !== undefined ||
    options?.labelCodeType !== undefined
  ) {
    await db.update(settings)
      .set({
        labelWidthMm: options.labelWidthMm ?? 32,
        labelHeightMm: options.labelHeightMm ?? 57,
        ...(options.labelCodeType !== undefined
          ? { labelCodeType: options.labelCodeType }
          : {}),
      })
      .where(eq(settings.userId, userId));
  }

  const [sterilizer] = await db.insert(sterilizers).values({
      userId,
      name: options?.sterilizerName ?? 'Autoclave Principal',
      shortCode: 'S01',
      currentCycleNumber: 0,
    }).returning();

  const [operator] = await db
    .insert(operators)
    .values({ userId, name: 'Marie Dupont' })
    .returning();

  const [device] = await db.insert(devices).values({
      userId,
      name: options?.deviceName ?? 'Turbine',
      category: 'Rotatif',
      dluDays: 90,
    }).returning();

  return { sterilizer, operator, device };
}

describe('PDF étiquettes', () => {
  it('produit autant de pages que d’exemplaires aux dimensions 32×57 mm', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedPdfCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 1,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 3 }],
    });

    const { bytes } = await generateLabelsPdf(db, userId, cycle.id);
    const doc = await PDFDocument.load(bytes.slice());
    assert.equal(doc.getPageCount(), 3);

    const expectedW = mmToPt(32);
    const expectedH = mmToPt(57);
    for (let i = 0; i < doc.getPageCount(); i += 1) {
      const { width, height } = doc.getPage(i).getSize();
      assert.ok(Math.abs(width - expectedW) < PAGE_SIZE_EPSILON);
      assert.ok(Math.abs(height - expectedH) < PAGE_SIZE_EPSILON);
    }
  });

  it('respecte les dimensions minimales 20×30 mm des settings', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedPdfCatalog(db, userId, {
      labelWidthMm: LABEL_MIN_SHORT_SIDE_MM,
      labelHeightMm: LABEL_MIN_LONG_SIDE_MM,
    });

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 1,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 2 }],
    });

    const { bytes } = await generateLabelsPdf(db, userId, cycle.id);
    const doc = await PDFDocument.load(bytes.slice());
    assert.equal(doc.getPageCount(), 2);

    const expectedW = mmToPt(LABEL_MIN_SHORT_SIDE_MM);
    const expectedH = mmToPt(LABEL_MIN_LONG_SIDE_MM);
    const { width, height } = doc.getPage(0).getSize();
    assert.ok(Math.abs(width - expectedW) < PAGE_SIZE_EPSILON);
    assert.ok(Math.abs(height - expectedH) < PAGE_SIZE_EPSILON);
  });

  it('conserve identifiant et DLU complets à 20×30 mm avec noms longs', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedPdfCatalog(db, userId, {
      deviceName: 'Détartreur ultrasons',
      sterilizerName: 'Autoclave Principal Cabinet Dentaire Nord',
      labelWidthMm: LABEL_MIN_SHORT_SIDE_MM,
      labelHeightMm: LABEL_MIN_LONG_SIDE_MM,
    });

    // N° de cycle long pour stresser la largeur de l’identifiant.
    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 99999,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 1 }],
    });

    const uniqueId = cycle.items[0]!.instances[0]!.uniqueId;
    const dluFr = formatDateFrPdf(cycle.items[0]!.dluDateFrozen);

    const { bytes } = await generateLabelsPdf(db, userId, cycle.id);
    const text = await extractPdfText(bytes);
    const compact = text.replace(/\s+/g, '');

    assert.ok(
      compact.includes(uniqueId),
      `Identifiant manquant ou tronqué dans le PDF : ${uniqueId}\nTexte: ${text}`,
    );
    assert.ok(
      compact.includes(dluFr) && (text.includes('DLU') || compact.includes(`DLU${dluFr}`)),
      `DLU manquante ou tronquée : ${dluFr}\nTexte: ${text}`,
    );
    // Pas d’ellipse sur l’identifiant.
    assert.equal(compact.includes(`${uniqueId.slice(0, -1)}…`), false);
  });

  for (const codeType of ['qr', 'datamatrix', 'code128'] as const) {
    it(`génère un PDF valide avec type de code ${codeType} (2 pages, 32×57 mm, image embarquée)`, async () => {
      const { db, userId } = await createTestDb();
      const { sterilizer, operator, device } = await seedPdfCatalog(db, userId, {
        labelCodeType: codeType,
      });

      const cycle = await createCycle(db, userId, {
        cycleDate: '2026-07-29',
        cycleNumber: 1,
        sterilizerId: sterilizer.id,
        operatorId: operator.id,
        checklistValidated: true,
        items: [{ deviceId: device.id, quantity: 2 }],
      });

      const { bytes } = await generateLabelsPdf(db, userId, cycle.id);

      assert.ok(bytes.length > 1000, 'Le PDF devrait contenir des données substantielles');
      assert.equal(await countPdfPages(bytes), 2);

      const doc = await PDFDocument.load(bytes.slice());
      const expectedW = mmToPt(32);
      const expectedH = mmToPt(57);
      for (let i = 0; i < doc.getPageCount(); i += 1) {
        const { width, height } = doc.getPage(i).getSize();
        assert.ok(Math.abs(width - expectedW) < PAGE_SIZE_EPSILON);
        assert.ok(Math.abs(height - expectedH) < PAGE_SIZE_EPSILON);
      }

      assert.ok(
        await firstPageHasEmbeddedImage(bytes),
        `Aucune image embarquée sur la première page pour le type ${codeType}`,
      );
    });
  }

  it('génère une étiquette unique textuelle pour un cycle de test (sans symbole)', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator } = await seedPdfCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 12,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      items: [],
      mode: 'test',
    });

    const { bytes, filename } = await generateLabelsPdf(db, userId, cycle.id);
    assert.equal(filename, 'etiquette-cycle-12.pdf');
    assert.equal(await countPdfPages(bytes), 1);

    const doc = await PDFDocument.load(bytes.slice());
    const { width, height } = doc.getPage(0).getSize();
    assert.ok(Math.abs(width - mmToPt(32)) < PAGE_SIZE_EPSILON);
    assert.ok(Math.abs(height - mmToPt(57)) < PAGE_SIZE_EPSILON);

    const text = await extractPdfText(bytes);
    assert.ok(text.includes('Cycle de test'), `Titre manquant.\nTexte: ${text}`);
    assert.ok(text.includes(formatDateFrPdf('2026-07-29')), `Date manquante.\nTexte: ${text}`);
    assert.ok(text.includes('Autoclave Principal'), `Stérilisateur manquant.\nTexte: ${text}`);
    assert.ok(
      text.includes('Cycle n°') && text.includes('12'),
      `N° de cycle manquant.\nTexte: ${text}`,
    );
    assert.ok(text.includes('Marie Dupont'), `Opérateur manquant.\nTexte: ${text}`);
    assert.equal(text.includes('DLU'), false, 'Pas de DLU sur une étiquette de test');
    assert.ok(
      !(await firstPageHasEmbeddedImage(bytes)),
      'Aucune image (code) attendue sur l’étiquette de test',
    );
  });

  it('refuse les étiquettes pour un cycle non conforme', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedPdfCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 1,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      nonconformityReason: 'Indicateur chimique non conforme',
      items: [{ deviceId: device.id, quantity: 1 }],
    });

    await assert.rejects(
      () => generateLabelsPdf(db, userId, cycle.id),
      (err: unknown) =>
        err instanceof AppError && err.code === 'LABELS_NOT_ALLOWED',
    );
  });
});

describe('PDF rapport', () => {
  it('conserve tous les identifiants avec 101 exemplaires (pagination)', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedPdfCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 1,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 101 }],
    });

    const allIds = cycle.items
      .flatMap((item) => item.instances)
      .map((inst) => inst.uniqueId);
    assert.equal(allIds.length, 101);

    const { bytes } = await generateReportPdf(db, userId, cycle.id);
    const text = await extractPdfText(bytes);
    const compact = text.replace(/\s+/g, '');

    const missing = allIds.filter((id) => !compact.includes(id));
    assert.equal(
      missing.length,
      0,
      `${missing.length} identifiant(s) absents du rapport (ex. ${missing.slice(0, 3).join(', ')})`,
    );

    // Le rapport doit s’étendre sur plusieurs pages pour 101 IDs.
    const pageCount = await countPdfPages(bytes);
    assert.ok(pageCount >= 2, 'Le rapport devrait paginer avec 101 exemplaires');
  });

  it('porte le branding Stério (titre, mention, logo embarqué) sur la 1re page', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedPdfCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 1,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 1 }],
    });

    const { bytes } = await generateReportPdf(db, userId, cycle.id);
    const text = await extractPdfText(bytes);

    assert.ok(
      text.includes('Rapport de cycle de stérilisation'),
      'Titre du rapport manquant',
    );
    assert.ok(
      text.includes('Document généré par Stério') &&
        text.includes('traçabilité fiabilisée'),
      `Mention Stério absente du rapport.\nTexte: ${text}`,
    );
    assert.ok(
      await firstPageHasEmbeddedImage(bytes),
      'Logo Stério attendu comme image embarquée sur la 1re page du rapport',
    );
  });

  it('omet la checklist pour un cycle de test (pas de « Non validé »)', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator } = await seedPdfCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 3,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      items: [],
      mode: 'test',
    });

    const { bytes } = await generateReportPdf(db, userId, cycle.id);
    const text = await extractPdfText(bytes);

    assert.ok(text.includes('Statut') && text.includes('Test'), `Statut Test manquant.\nTexte: ${text}`);
    assert.equal(
      text.includes('Checklist de conformité'),
      false,
      'La checklist ne doit pas apparaître sur un rapport de test',
    );
    assert.equal(
      text.includes('Non validé'),
      false,
      '« Non validé » ne doit pas apparaître sur un rapport de test',
    );
    assert.equal(
      text.includes('la checklist n’est pas exigée'),
      false,
      'La note d’exemption checklist ne doit plus apparaître',
    );
    assert.ok(
      text.includes('Aucun dispositif') || text.includes('cycle de test'),
      `Mention charge vide attendue.\nTexte: ${text}`,
    );
  });
});
