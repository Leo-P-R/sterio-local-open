/**
 * Tests unitaires — export CSV d’un cycle (1 ligne = 1 exemplaire).
 *
 * Vérifie : BOM UTF-8, séparateur `;`, dates FR, statut FR, granularité
 * exemplaire, CSV en-tête seul sans instance, échappement des `;` dans un nom.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createTestDb } from '../db/test-db.js';
import { devices, operators, sterilizers } from '../db/schema.js';
import { createCycle } from '../services/cycles.js';
import {
  CYCLE_CSV_HEADERS,
  buildCycleCsvFilename,
  generateCycleCsv,
} from './cycle-export.js';
import { CSV_LINE_ENDING, CSV_SEPARATOR, CSV_UTF8_BOM } from './format.js';

/** Catalogue minimal pour les scénarios d'export CSV. */
async function seedCsvCatalog(
  db: Awaited<ReturnType<typeof createTestDb>>['db'],
  userId: number,
  options?: { deviceName?: string; category?: string },
) {
  const [sterilizer] = await db.insert(sterilizers).values({
      userId,
      name: 'Autoclave Principal',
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
      category: options?.category ?? 'Rotatif',
      dluDays: 90,
    }).returning();

  return { sterilizer: sterilizer!, operator: operator!, device: device! };
}

/** Décode le buffer CSV en texte UTF-8. */
function decodeCsv(bytes: Buffer): string {
  return bytes.toString('utf8');
}

/** Découpe le corps CSV (sans BOM) en lignes non vides. */
function csvLines(document: string): string[] {
  const withoutBom = document.startsWith(CSV_UTF8_BOM)
    ? document.slice(CSV_UTF8_BOM.length)
    : document;
  return withoutBom.split(CSV_LINE_ENDING).filter((line) => line.length > 0);
}

describe('Export CSV cycle', () => {
  it('préfixe le BOM UTF-8 et utilise le séparateur point-virgule', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedCsvCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 158,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 1 }],
    });

    const { bytes } = await generateCycleCsv(db, userId, cycle.id);
    const text = decodeCsv(bytes);

    assert.ok(text.startsWith(CSV_UTF8_BOM), 'Le CSV doit commencer par le BOM UTF-8');
    const header = csvLines(text)[0];
    assert.equal(header, CYCLE_CSV_HEADERS.join(CSV_SEPARATOR));
  });

  it('produit une ligne par exemplaire (quantité 3 → 3 lignes) avec dates et statut FR', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedCsvCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 158,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 3 }],
    });

    const { bytes, filename } = await generateCycleCsv(db, userId, cycle.id);
    const lines = csvLines(decodeCsv(bytes));

    assert.equal(filename, 'cycle-158-2026-07-29.csv');
    assert.equal(lines.length, 4, '1 en-tête + 3 exemplaires');

    const dataRows = lines.slice(1);
    for (const row of dataRows) {
      const cells = row.split(CSV_SEPARATOR);
      assert.equal(cells.length, CYCLE_CSV_HEADERS.length);
      // Identifiant unique AAAAMMJJ-SXX-CCC-NN
      assert.match(cells[0]!, /^20260729-S01-158-\d{2}$/);
      assert.equal(cells[1], 'Turbine');
      assert.equal(cells[2], 'Rotatif');
      // DLU = 29/07/2026 + 90 jours = 27/10/2026
      assert.equal(cells[3], '27/10/2026');
      assert.equal(cells[4], '29/07/2026');
      assert.equal(cells[5], '158');
      assert.equal(cells[6], 'Autoclave Principal');
      assert.equal(cells[7], 'S01');
      assert.equal(cells[8], 'Marie Dupont');
      assert.equal(cells[9], 'Conforme');
    }

    // Séquences distinctes dans l’ordre
    const ids = dataRows.map((row) => row.split(CSV_SEPARATOR)[0]);
    assert.deepEqual(ids, [
      '20260729-S01-158-01',
      '20260729-S01-158-02',
      '20260729-S01-158-03',
    ]);
  });

  it('renvoie un CSV avec en-tête seul pour un cycle sans instance (non conforme)', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedCsvCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 10,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      nonconformityReason: 'Test Hélix échoué',
      items: [{ deviceId: device.id, quantity: 2 }],
    });

    const { bytes, filename } = await generateCycleCsv(db, userId, cycle.id);
    const lines = csvLines(decodeCsv(bytes));

    assert.equal(filename, 'cycle-10-2026-07-29.csv');
    assert.equal(lines.length, 1, 'En-tête uniquement — aucune instance');
    assert.equal(lines[0], CYCLE_CSV_HEADERS.join(CSV_SEPARATOR));
  });

  it('échappe les cellules contenant un point-virgule', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, device } = await seedCsvCatalog(db, userId, {
      deviceName: 'Cassette; examen',
      category: 'Kit; A',
    });

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-08-01',
      cycleNumber: 1,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: device.id, quantity: 1 }],
    });

    const { bytes } = await generateCycleCsv(db, userId, cycle.id);
    const dataRow = csvLines(decodeCsv(bytes))[1]!;

    assert.ok(
      dataRow.includes('"Cassette; examen"'),
      'Le nom avec ; doit être entre guillemets',
    );
    assert.ok(
      dataRow.includes('"Kit; A"'),
      'La catégorie avec ; doit être entre guillemets',
    );
  });

  it('buildCycleCsvFilename respecte le format convenu', async () => {
    assert.equal(
      buildCycleCsvFilename(158, '2026-07-29'),
      'cycle-158-2026-07-29.csv',
    );
  });
});
