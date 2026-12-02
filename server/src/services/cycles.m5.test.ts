/**
 * Tests unitaires — tableau de bord M5 (liste, stats, édition, suppression).
 *
 * Couvre : filtres combinables, stats du mois, recalcul d’identifiants si la
 * charge change, suppression complète (métadonnées + objets de stockage).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { todayIsoDateLocal } from '@sterio/shared';

import { createTestDb } from '../db/test-db.js';
import {
  attachments,
  cycleItems,
  cycles,
  sterilizedInstances,
  sterilizers,
} from '../db/schema.js';
import { seedCatalogM5 } from '../db/test-seed.js';
import { AppError } from '../errors.js';
import { getStorage, StorageNotFoundError } from '../storage/index.js';
import {
  addAttachments,
  deleteCycleStoredObjects,
  getAttachmentById,
} from './attachments.js';
import {
  chargeSignature,
  createCycle,
  currentMonthDateBounds,
  deleteCycle,
  getCurrentMonthStats,
  listCycles,
  updateCycle,
} from './cycles.js';

describe('chargeSignature', () => {
  it('ignore l’ordre des lignes', async () => {
    assert.equal(
      chargeSignature([
        { deviceId: 2, quantity: 1 },
        { deviceId: 1, quantity: 3 },
      ]),
      chargeSignature([
        { deviceId: 1, quantity: 3 },
        { deviceId: 2, quantity: 1 },
      ]),
    );
  });
});

describe('getCurrentMonthStats', () => {
  it('compte les exemplaires conformes et tous les cycles du mois', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalogM5(db, userId);
    const today = todayIsoDateLocal();
    const { dateFrom } = currentMonthDateBounds(today);

    // Cycle conforme ce mois : 3 exemplaires.
    await createCycle(db, userId, {
      cycleDate: today,
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 3 }],
    });

    // Non conforme : charge conservée mais exclus des dispositifs stérilisés.
    await createCycle(db, userId, {
      cycleDate: today,
      cycleNumber: 12,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      nonconformityReason: 'Sachet percé',
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    // Test : compté dans les cycles, pas dans les dispositifs.
    await createCycle(db, userId, {
      cycleDate: today,
      cycleNumber: 13,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      mode: 'test',
      items: [],
    });

    // Cycle hors mois (mois précédent) : ignoré.
    const prevMonthDay =
      dateFrom > '2020-01-01'
        ? (() => {
            const d = new Date(`${dateFrom}T12:00:00.000Z`);
            d.setUTCDate(d.getUTCDate() - 1);
            return d.toISOString().slice(0, 10);
          })()
        : '2019-12-31';

    // Réaligne le compteur pour permettre un numéro bas sur une date passée.
    await db.update(sterilizers)
      .set({ currentCycleNumber: 0 })
      .where(eq(sterilizers.id, sterilizer.id))
      ;

    await createCycle(db, userId, {
      cycleDate: prevMonthDay,
      cycleNumber: 1,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 10 }],
    });

    const stats = await getCurrentMonthStats(db, userId);
    assert.equal(stats.devicesSterilized, 3);
    assert.equal(stats.cyclesCount, 3);
    assert.equal(stats.month, currentMonthDateBounds().dateFrom.slice(0, 7));
  });
});

describe('listCycles', () => {
  it('filtre et combine plage, statut, stérilisateur, opérateur, n°, dispositif', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, sterilizer2, operator, operator2, turbine, forceps } =
      await seedCatalogM5(db, userId);

    const c1 = await createCycle(db, userId, {
      cycleDate: '2026-07-10',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    await createCycle(db, userId, {
      cycleDate: '2026-07-15',
      cycleNumber: 12,
      sterilizerId: sterilizer.id,
      operatorId: operator2.id,
      checklistValidated: false,
      nonconformityReason: 'Humidité',
      items: [{ deviceId: forceps.id, quantity: 1 }],
    });

    await createCycle(db, userId, {
      cycleDate: '2026-07-20',
      cycleNumber: 6,
      sterilizerId: sterilizer2.id,
      operatorId: operator.id,
      checklistValidated: false,
      mode: 'test',
      items: [],
    });

    // Filtre dispositif « Turbine » → uniquement c1.
    const byDevice = await listCycles(db, userId, { device: 'turb' });
    assert.equal(byDevice.total, 1);
    assert.equal(byDevice.items[0]?.id, c1.id);
    assert.equal(byDevice.items[0]?.deviceCount, 2);
    assert.equal(byDevice.items[0]?.hasAttachments, false);

    // Combinaison : stérilisateur S01 + statut non conforme.
    const combo = await listCycles(db, userId, {
      sterilizerId: sterilizer.id,
      status: 'non_conforme',
    });
    assert.equal(combo.total, 1);
    assert.equal(combo.items[0]?.operatorName, 'Assistante Léa');

    // Plage de dates + n° de cycle.
    const byNumber = await listCycles(db, userId, {
      dateFrom: '2026-07-01',
      dateTo: '2026-07-31',
      cycleNumber: 11,
    });
    assert.equal(byNumber.total, 1);
    assert.equal(byNumber.items[0]?.cycleNumber, 11);

    // Pagination : 2 par page.
    const page1 = await listCycles(db, userId, { page: 1, pageSize: 2 });
    assert.equal(page1.items.length, 2);
    assert.equal(page1.total, 3);
    // Ordre récent → ancien.
    assert.ok(page1.items[0]!.cycleDate >= page1.items[1]!.cycleDate);

    const page2 = await listCycles(db, userId, { page: 2, pageSize: 2 });
    assert.equal(page2.items.length, 1);
  });

  it('filtre par deviceId et agrège deviceCount / hasAttachments sans N+1', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine, forceps } = await seedCatalogM5(db, userId);

    const withTurbine = await createCycle(db, userId, {
      cycleDate: '2026-07-10',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    await createCycle(db, userId, {
      cycleDate: '2026-07-11',
      cycleNumber: 12,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: forceps.id, quantity: 1 }],
    });

    const byDeviceId = await listCycles(db, userId, { deviceId: turbine.id });
    assert.equal(byDeviceId.total, 1);
    assert.equal(byDeviceId.items[0]?.id, withTurbine.id);
    assert.equal(byDeviceId.items[0]?.deviceCount, 2);

    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);
    await addAttachments(db, userId, withTurbine.id, [
      {
        originalFilename: 'helix.png',
        mimeType: 'image/png',
        buffer: pngBuffer,
      },
    ]);

    const listed = await listCycles(db, userId, { pageSize: 10 });
    assert.equal(listed.items.length, 2);
    const rowWithAtt = listed.items.find((item) => item.id === withTurbine.id);
    const rowWithoutAtt = listed.items.find((item) => item.id !== withTurbine.id);
    assert.equal(rowWithAtt?.hasAttachments, true);
    assert.equal(rowWithoutAtt?.hasAttachments, false);
    assert.equal(rowWithoutAtt?.deviceCount, 1);
  });

  it('retourne une liste vide si le filtre dispositif ne correspond à aucun cycle', async () => {
    const { db, userId } = await createTestDb();
    await seedCatalogM5(db, userId);
    const empty = await listCycles(db, userId, { device: 'inexistant-xyz' });
    assert.equal(empty.total, 0);
    assert.equal(empty.items.length, 0);
  });
});

describe('updateCycle', () => {
  it('recalcule les identifiants lorsque la charge change', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine, forceps } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    const oldIds = created.items.flatMap((item) =>
      item.instances.map((inst) => inst.uniqueId),
    );
    assert.deepEqual(oldIds, ['20260729-S01-11-01', '20260729-S01-11-02']);

    // Édition : charge remplacée (turbine → pince × 3) — sans contrôle compteur.
    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: forceps.id, quantity: 3 }],
    });

    const newIds = updated.items.flatMap((item) =>
      item.instances.map((inst) => inst.uniqueId),
    );
    assert.deepEqual(newIds, [
      '20260729-S01-11-01',
      '20260729-S01-11-02',
      '20260729-S01-11-03',
    ]);
    assert.equal(updated.items[0]?.deviceNameFrozen, 'Pince');
    assert.equal(updated.items.length, 1);

    // Les anciennes instances ne doivent plus exister.
    const remaining = await db.select().from(sterilizedInstances);
    assert.equal(remaining.length, 3);
  });

  it('autorise un numéro de cycle ≤ compteur à l’édition (pas à la création)', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    // Compteur maintenant à 11 ; on peut quand même baisser le n° en édition.
    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 5,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    assert.equal(updated.cycleNumber, 5);
    // N° de cycle modifié sans charge → identifiants régénérés (segment CCC).
    assert.equal(updated.items[0]?.instances[0]?.uniqueId, '20260729-S01-5-01');
  });

  it('régénère les identifiants quand seul le n° de cycle change', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    assert.deepEqual(
      created.items[0]?.instances.map((i) => i.uniqueId),
      ['20260729-S01-11-01', '20260729-S01-11-02'],
    );

    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 42,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    assert.equal(updated.cycleNumber, 42);
    assert.equal(updated.items[0]?.dluDateFrozen, created.items[0]?.dluDateFrozen);
    assert.deepEqual(
      updated.items[0]?.instances.map((i) => i.uniqueId),
      ['20260729-S01-42-01', '20260729-S01-42-02'],
    );
  });

  it('régénère les identifiants quand seul le stérilisateur change', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, sterilizer2, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    assert.equal(created.items[0]?.instances[0]?.uniqueId, '20260729-S01-11-01');

    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer2.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    assert.equal(updated.sterilizerId, sterilizer2.id);
    assert.equal(updated.items[0]?.instances[0]?.uniqueId, '20260729-S02-11-01');
  });

  it('régénère les identifiants quand date et n° de cycle changent ensemble', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-20',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 15,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    assert.equal(updated.items[0]?.dluDateFrozen, '2026-10-27');
    assert.equal(updated.items[0]?.instances[0]?.uniqueId, '20260729-S01-15-01');
  });

  it('régénère les identifiants quand n° de cycle et stérilisateur changent ensemble', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, sterilizer2, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 7,
      sterilizerId: sterilizer2.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    assert.equal(updated.items[0]?.instances[0]?.uniqueId, '20260729-S02-7-01');
  });

  it('conserve les identifiants si date, n°, stérilisateur et charge sont inchangés', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, operator2, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const originalId = created.items[0]?.instances[0]?.uniqueId;

    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator2.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    assert.equal(updated.operatorName, 'Assistante Léa');
    assert.equal(updated.items[0]?.instances[0]?.uniqueId, originalId);
  });

  it('refuse l’édition vers un stérilisateur archivé', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalogM5(db, userId);

    const [archivedSterilizer] = await db.insert(sterilizers).values({
        userId,
        name: 'Ancienne autoclave',
        shortCode: 'S99',
        currentCycleNumber: 0,
        archived: true,
      }).returning();

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    await assert.rejects(
      () =>
        updateCycle(db, userId, created.id, {
          cycleDate: '2026-07-29',
          cycleNumber: 11,
          sterilizerId: archivedSterilizer!.id,
          operatorId: operator.id,
          checklistValidated: true,
          items: [{ deviceId: turbine.id, quantity: 1 }],
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /archivé/i);
        return true;
      },
    );
  });

  it('recalcule DLU et identifiants quand la date change (charge inchangée)', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-20',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    assert.equal(created.items[0]?.dluDaysFrozen, 90);
    assert.equal(created.items[0]?.dluDateFrozen, '2026-10-18');
    assert.deepEqual(
      created.items[0]?.instances.map((i) => i.uniqueId),
      ['20260720-S01-11-01', '20260720-S01-11-02'],
    );

    const updated = await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    // dluDaysFrozen conservé ; dluDateFrozen recalculé ; IDs régénérés avec la nouvelle date.
    assert.equal(updated.items[0]?.dluDaysFrozen, 90);
    assert.equal(updated.items[0]?.dluDateFrozen, '2026-10-27');
    assert.deepEqual(
      updated.items[0]?.instances.map((i) => i.uniqueId),
      ['20260729-S01-11-01', '20260729-S01-11-02'],
    );
    assert.equal(updated.items[0]?.deviceNameFrozen, 'Turbine');
  });

  it('monte le compteur cible à max(actuel, n° édité) sans jamais décrémenter', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, sterilizer2, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    // Compteur S01 = 11. Édition vers n° 20 → compteur passe à 20.
    await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 20,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });
    let [st] = await db.select().from(sterilizers).where(eq(sterilizers.id, sterilizer.id))
    assert.equal(st?.currentCycleNumber, 20);

    // Édition vers n° 15 → compteur reste à 20 (jamais de décrément).
    await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 15,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });
    [st] = await db.select().from(sterilizers).where(eq(sterilizers.id, sterilizer.id))
    assert.equal(st?.currentCycleNumber, 20);

    // Changement de stérilisateur vers S02 (compteur 5) avec n° 15 → S02 passe à 15.
    await updateCycle(db, userId, created.id, {
      cycleDate: '2026-07-29',
      cycleNumber: 15,
      sterilizerId: sterilizer2.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });
    const [s2] = await db.select().from(sterilizers).where(eq(sterilizers.id, sterilizer2.id))
    assert.equal(s2?.currentCycleNumber, 15);
    // S01 n’est pas décrémenté.
    [st] = await db.select().from(sterilizers).where(eq(sterilizers.id, sterilizer.id))
    assert.equal(st?.currentCycleNumber, 20);
  });
});

describe('deleteCycle', () => {
  it('supprime le cycle, les instances et les fichiers de pièces jointes', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalogM5(db, userId);

    const created = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 11,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);

    const [att] = await addAttachments(db, userId, created.id, [
      {
        originalFilename: 'test-helix.png',
        mimeType: 'image/png',
        buffer: pngBuffer,
      },
    ]);
    assert.ok(att);

    const stored = await getAttachmentById(db, userId, att.id);
    assert.deepEqual(await getStorage().getBuffer(stored.storedPath), pngBuffer);

    const fileRows = await db
      .select()
      .from(attachments)
      .where(eq(attachments.cycleId, created.id))
      ;
    assert.equal(fileRows.length, 1);

    await deleteCycle(db, userId, created.id);

    const cycleRows = await db.select().from(cycles).where(eq(cycles.id, created.id));
    assert.equal(cycleRows.length, 0);
    const itemRows = await db
      .select()
      .from(cycleItems)
      .where(eq(cycleItems.cycleId, created.id));
    assert.equal(itemRows.length, 0);
    const attRows = await db
      .select()
      .from(attachments)
      .where(eq(attachments.id, att.id));
    assert.equal(attRows.length, 0);
    await assert.rejects(
      () => getStorage().getBuffer(stored.storedPath),
      (err: unknown) => err instanceof StorageNotFoundError,
    );
  });

  it('lève 404 si le cycle est inconnu', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () => deleteCycle(db, userId, 9999),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 404);
        return true;
      },
    );
  });
});

describe('deleteCycleStoredObjects', () => {
  it('est idempotent si le préfixe est vide', async () => {
    await deleteCycleStoredObjects(42, 987654321);
    await deleteCycleStoredObjects(42, 987654321);
  });
});
