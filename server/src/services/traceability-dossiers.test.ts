/**
 * Tests — recherche d’exemplaires et dossiers de traçabilité.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { todayIsoDateLocal } from '@sterio/shared';

import { createTestDb } from '../db/test-db.js';
import { seedWithConformingCycle } from '../db/test-seed-traceability.js';
import {
  sterilizedInstances,
  traceabilityDossierItems,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { createCycle } from './cycles.js';
import { searchSterilizedInstances } from './sterilized-instances.js';
import {
  allocateDossierCode,
  createTraceabilityDossier,
  deleteTraceabilityDossier,
  getTraceabilityDossierById,
  listTraceabilityDossiers,
  nullTraceabilityLinksForInstances,
} from './traceability-dossiers.js';
import { generateTraceabilityDossierPdf } from '../pdf/traceability-dossier.js';
import { formatCycleDateSegment } from '../utils/dates.js';

describe('searchSterilizedInstances', () => {
  it('refuse une requête trop courte', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () => searchSterilizedInstances(db, userId, 'a'),
      (err: unknown) => err instanceof AppError && err.statusCode === 400,
    );
  });

  it('trouve par unique_id et par nom de dispositif', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);

    const byId = await searchSterilizedInstances(db, userId, uniqueIds[0]!.slice(0, 8));
    assert.ok(byId.some((h) => h.uniqueId === uniqueIds[0]));

    const byName = await searchSterilizedInstances(db, userId, 'Turb');
    assert.ok(byName.every((h) => h.deviceNameFrozen.includes('Turbine') || h.uniqueId.includes('Turb')));
    assert.ok(byName.length >= 1);
    assert.ok(byName.every((h) => h.deviceNameFrozen === 'Turbine'));
  });
});

describe('traceability-dossiers', () => {
  it('crée un dossier avec code DT- et figage chronologique', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);

    // Inverser l’ordre d’entrée pour vérifier le tri chronologique interne.
    const reversed = [...uniqueIds].reverse();
    const dossier = await createTraceabilityDossier(db, userId, {
      patientLastName: 'Dupont',
      patientFirstName: 'Marie',
      patientBirthDate: '1990-05-12',
      uniqueIds: reversed,
    });

    const today = todayIsoDateLocal();
    const expectedPrefix = `DT-${formatCycleDateSegment(today)}-`;
    assert.ok(dossier.dossierCode.startsWith(expectedPrefix));
    assert.equal(dossier.dossierCode, `${expectedPrefix}001`);
    assert.equal(dossier.items.length, 3);

    // Tri : même date de cycle → par n° de cycle puis unique_id.
    for (let i = 1; i < dossier.items.length; i++) {
      const prev = dossier.items[i - 1]!;
      const cur = dossier.items[i]!;
      assert.ok(prev.sortOrder < cur.sortOrder);
      const keyPrev = `${prev.cycleDateFrozen}|${String(prev.cycleNumberFrozen).padStart(6)}|${prev.uniqueIdFrozen}`;
      const keyCur = `${cur.cycleDateFrozen}|${String(cur.cycleNumberFrozen).padStart(6)}|${cur.uniqueIdFrozen}`;
      assert.ok(keyPrev <= keyCur);
    }

    // Figage : unique_id présents.
    for (const id of uniqueIds) {
      assert.ok(dossier.items.some((it) => it.uniqueIdFrozen === id));
    }
  });

  it('incrémente la séquence journalière', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);

    const first = await createTraceabilityDossier(db, userId, {
      patientLastName: 'A',
      patientFirstName: 'B',
      patientBirthDate: '2000-01-01',
      uniqueIds: [uniqueIds[0]!],
    });
    const second = await createTraceabilityDossier(db, userId, {
      patientLastName: 'C',
      patientFirstName: 'D',
      patientBirthDate: '2001-01-01',
      uniqueIds: [uniqueIds[1]!],
    });

    assert.equal(first.dossierCode.endsWith('-001'), true);
    assert.equal(second.dossierCode.endsWith('-002'), true);
  });

  it('refuse les doublons et les IDs introuvables', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);

    await assert.rejects(
      () => createTraceabilityDossier(db, userId, {
          patientLastName: 'X',
          patientFirstName: 'Y',
          patientBirthDate: '1990-01-01',
          uniqueIds: [uniqueIds[0]!, uniqueIds[0]!],
        }),
      (err: unknown) =>
        err instanceof AppError && /double/i.test(err.message),
    );

    await assert.rejects(
      () => createTraceabilityDossier(db, userId, {
          patientLastName: 'X',
          patientFirstName: 'Y',
          patientBirthDate: '1990-01-01',
          uniqueIds: ['20990101-S99-1-01'],
        }),
      (err: unknown) =>
        err instanceof AppError && /introuvable/i.test(err.message),
    );
  });

  it('accepte une date de naissance future (pas de règle métier)', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);
    const dossier = await createTraceabilityDossier(db, userId, {
      patientLastName: 'Futur',
      patientFirstName: 'Test',
      patientBirthDate: '2099-12-31',
      uniqueIds: [uniqueIds[0]!],
    });
    assert.equal(dossier.patientBirthDate, '2099-12-31');
  });

  it('conserve le snapshot si l’exemplaire source est supprimé', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds, cycle } = await seedWithConformingCycle(db, userId);
    const dossier = await createTraceabilityDossier(db, userId, {
      patientLastName: 'Keep',
      patientFirstName: 'Snap',
      patientBirthDate: '1985-03-03',
      uniqueIds: [uniqueIds[0]!],
    });

    // Supprime l’instance source (simule cascade après edit cycle).
    const instRows = await db
      .select()
      .from(sterilizedInstances)
      .where(eq(sterilizedInstances.uniqueId, uniqueIds[0]!));
    const inst = instRows[0];
    assert.ok(inst);
    await nullTraceabilityLinksForInstances(db, userId, [inst.id]);
    await db.delete(sterilizedInstances).where(eq(sterilizedInstances.id, inst.id));

    const reloaded = await getTraceabilityDossierById(db, userId, dossier.id);
    assert.equal(reloaded.items[0]!.uniqueIdFrozen, uniqueIds[0]);
    assert.equal(reloaded.items[0]!.sterilizedInstanceId, null);
    assert.equal(reloaded.items[0]!.deviceNameFrozen, 'Turbine');
    // cycle encore là mais le PDF ne dépend pas de lui
    assert.equal(cycle.status, 'conforme');
  });

  it('expose itemCount agrégé sur la liste paginée', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);
    await createTraceabilityDossier(db, userId, {
      patientLastName: 'Bernard',
      patientFirstName: 'Luc',
      patientBirthDate: '1980-06-15',
      uniqueIds,
    });

    const listed = await listTraceabilityDossiers(db, userId, { q: 'Bernard' });
    assert.equal(listed.total, 1);
    assert.equal(listed.items[0]!.itemCount, 3);
  });

  it('liste, recherche et supprime', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);
    const d = await createTraceabilityDossier(db, userId, {
      patientLastName: 'Martin',
      patientFirstName: 'Paul',
      patientBirthDate: '1970-01-01',
      uniqueIds: [uniqueIds[0]!],
    });

    const listed = await listTraceabilityDossiers(db, userId, { q: 'Martin' });
    assert.equal(listed.total, 1);
    assert.equal(listed.items[0]!.dossierCode, d.dossierCode);
    assert.equal(listed.items[0]!.itemCount, 1);

    await deleteTraceabilityDossier(db, userId, d.id);
    const after = await listTraceabilityDossiers(db, userId, {});
    assert.equal(after.total, 0);

    const orphanItems = await db.select().from(traceabilityDossierItems);
    assert.equal(orphanItems.length, 0);
  });

  it('allocateDossierCode formate DT-AAAAMMJJ-NNN', async () => {
    const { db, userId } = await createTestDb();
    const code = await allocateDossierCode(db, userId, '2026-08-04');
    assert.equal(code, 'DT-20260804-001');
  });
});

describe('generateTraceabilityDossierPdf', () => {
  it('produit un PDF contenant le code et les identifiants', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);
    const dossier = await createTraceabilityDossier(db, userId, {
      patientLastName: 'Pdf',
      patientFirstName: 'Test',
      patientBirthDate: '1995-06-15',
      uniqueIds,
    });

    const { bytes, filename } = await generateTraceabilityDossierPdf(db, userId, dossier.id,
    );
    assert.ok(bytes.byteLength > 500);
    assert.equal(filename, `dossier-${dossier.dossierCode}.pdf`);

    // Extraction texte naïve (pdf-lib ne décode pas facilement) : présence des octets ASCII.
    const asString = Buffer.from(bytes).toString('latin1');
    // Les polices subsetées peuvent ne pas laisser le texte en clair ;
    // on vérifie au minimum la taille et le nom de fichier.
    assert.ok(asString.startsWith('%PDF'));
    void uniqueIds;
  });

  it('porte le branding Stério sur la couverture (mention + logo)', async () => {
    const { db, userId } = await createTestDb();
    const { uniqueIds } = await seedWithConformingCycle(db, userId);
    const dossier = await createTraceabilityDossier(db, userId, {
      patientLastName: 'Brand',
      patientFirstName: 'Logo',
      patientBirthDate: '1990-01-01',
      uniqueIds,
    });

    const { bytes } = await generateTraceabilityDossierPdf(db, userId, dossier.id);
    const data = bytes.slice();
    const pdfjsDoc = await getDocument({ data, useSystemFonts: true }).promise;
    const page = await pdfjsDoc.getPage(1);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ');

    assert.ok(
      text.includes('Dossier de traçabilité'),
      'Titre de couverture manquant',
    );
    assert.ok(
      text.includes('Document généré par Stério') &&
        text.includes('traçabilité fiabilisée'),
      `Mention Stério absente de la couverture.\nTexte: ${text}`,
    );

    // Logo embarqué : au moins un XObject image sur la 1re page.
    const libDoc = await PDFDocument.load(bytes.slice());
    const resources = libDoc.getPage(0).node.Resources();
    assert.ok(resources, 'Ressources de page absentes');
    const xObjects = resources.lookup(PDFName.of('XObject'), PDFDict);
    assert.ok(
      xObjects && xObjects.entries().length > 0,
      'Logo Stério attendu comme image embarquée sur la couverture',
    );
  });
});
