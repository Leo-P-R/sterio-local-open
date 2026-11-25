/**
 * Tests unitaires — service de création de cycles (jalon M3).
 *
 * Vérifie : format et unicité des identifiants, séquence redémarrant à 1,
 * calcul DLU, mise à jour du compteur, motif requis en non-conformité,
 * refus compteur/date/quantité, rollback après collision.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import {
  MAX_CYCLE_ITEM_QUANTITY,
  todayIsoDateLocal,
} from '@sterio/shared';

import { createTestDb } from '../db/test-db.js';
import { seedCatalog } from '../db/test-seed.js';
import {
  cycleItems,
  cycles,
  sterilizedInstances,
  sterilizers,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { createCycle, cycleNumberTooLowMessage } from './cycles.js';
import { computeDluDate, requireCycleDate } from '../utils/dates.js';
import { buildUniqueId } from '../utils/uniqueId.js';

describe('buildUniqueId', () => {
  it('formate un identifiant conforme au PRD §7.1', async () => {
    assert.equal(
      buildUniqueId('2026-07-29', 'S01', 158, 4),
      '20260729-S01-158-04',
    );
  });

  it('n’ajoute pas de zéro devant les séquences ≥ 10', async () => {
    assert.equal(
      buildUniqueId('2026-07-29', 'S01', 158, 12),
      '20260729-S01-158-12',
    );
  });
});

describe('computeDluDate', () => {
  it('ajoute les jours de DLU à la date du cycle', async () => {
    assert.equal(computeDluDate('2026-07-29', 90), '2026-10-27');
    assert.equal(computeDluDate('2026-07-29', 30), '2026-08-28');
  });
});

describe('requireCycleDate', () => {
  it('refuse une date postérieure à aujourd’hui', async () => {
    assert.throws(
      () => requireCycleDate('2099-12-31'),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.match(err.message, /postérieure/i);
        return true;
      },
    );
  });

  it('accepte une date passée ou aujourd’hui', async () => {
    const today = todayIsoDateLocal();
    assert.equal(requireCycleDate(today), today);
    assert.equal(requireCycleDate('2020-01-01'), '2020-01-01');
  });
});

describe('createCycle', () => {
  it('génère des identifiants uniques et redémarre la séquence à 1', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine, forceps } = await seedCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 158,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [
        { deviceId: turbine.id, quantity: 2 },
        { deviceId: forceps.id, quantity: 1 },
      ],
    });

    assert.equal(cycle.status, 'conforme');
    const allInstances = cycle.items.flatMap((item) => item.instances);
    assert.equal(allInstances.length, 3);

    const ids = allInstances.map((i) => i.uniqueId);
    assert.deepEqual(ids, [
      '20260729-S01-158-01',
      '20260729-S01-158-02',
      '20260729-S01-158-03',
    ]);
    assert.equal(new Set(ids).size, 3);
    assert.equal(allInstances[0]?.sequenceNumber, 1);
  });

  it('fige les DLU et met à jour le compteur du stérilisateur', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 158,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const item = cycle.items[0];
    assert.ok(item);
    assert.equal(item.dluDaysFrozen, 90);
    assert.equal(item.dluDateFrozen, '2026-10-27');
    assert.equal(item.deviceNameFrozen, 'Turbine');

    const [updatedSterilizer] = await db
      .select()
      .from(sterilizers)
      .where(eq(sterilizers.id, sterilizer.id));
    assert.equal(updatedSterilizer?.currentCycleNumber, 158);
  });

  it('exige un motif pour un cycle non conforme et ne génère pas d’instances', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalog(db, userId);

    await assert.rejects(
      () => createCycle(db, userId, {
          cycleDate: '2026-07-29',
          cycleNumber: 159,
          sterilizerId: sterilizer.id,
          operatorId: operator.id,
          checklistValidated: false,
          items: [{ deviceId: turbine.id, quantity: 1 }],
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.match(err.message, /motif/i);
        return true;
      },
    );

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 159,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      nonconformityReason: 'Témoin température incorrect',
      items: [{ deviceId: turbine.id, quantity: 2 }],
    });

    assert.equal(cycle.status, 'non_conforme');
    assert.equal(cycle.items[0]?.quantity, 2);
    assert.equal(cycle.items[0]?.instances.length, 0);

    const [updatedSterilizer] = await db
      .select()
      .from(sterilizers)
      .where(eq(sterilizers.id, sterilizer.id));
    assert.equal(updatedSterilizer?.currentCycleNumber, 159);
  });

  it('enregistre un cycle de test sans dispositifs ni instances', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator } = await seedCatalog(db, userId);

    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 160,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: false,
      items: [],
      mode: 'test',
    });

    assert.equal(cycle.status, 'test');
    assert.equal(cycle.items.length, 0);

    const [updatedSterilizer] = await db
      .select()
      .from(sterilizers)
      .where(eq(sterilizers.id, sterilizer.id));
    assert.equal(updatedSterilizer?.currentCycleNumber, 160);
  });

  it('refuse un numéro de cycle inférieur ou égal au compteur', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalog(db, userId);

    await assert.rejects(
      () => createCycle(db, userId, {
          cycleDate: '2026-07-29',
          cycleNumber: 157,
          sterilizerId: sterilizer.id,
          operatorId: operator.id,
          checklistValidated: true,
          items: [{ deviceId: turbine.id, quantity: 1 }],
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.message, cycleNumberTooLowMessage(157));
        assert.equal(err.statusCode, 400);
        return true;
      },
    );

    const st = await db
      .select()
      .from(sterilizers)
      .where(eq(sterilizers.id, sterilizer.id));
    assert.equal(st[0]?.currentCycleNumber, 157);
  });

  it('refuse une quantité au-delà de la limite', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalog(db, userId);

    await assert.rejects(
      () => createCycle(db, userId, {
          cycleDate: '2026-07-29',
          cycleNumber: 158,
          sterilizerId: sterilizer.id,
          operatorId: operator.id,
          checklistValidated: true,
          items: [{ deviceId: turbine.id, quantity: MAX_CYCLE_ITEM_QUANTITY + 1 }],
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.match(err.message, /quantité/i);
        return true;
      },
    );
  });

  it('rollback complet après collision d’identifiants', async () => {
    const { db, userId } = await createTestDb();
    const { sterilizer, operator, turbine } = await seedCatalog(db, userId);

    await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 158,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const cyclesBefore = (await db.select().from(cycles)).length;
    const itemsBefore = (await db.select().from(cycleItems)).length;
    const instancesBefore = (await db.select().from(sterilizedInstances)).length;

    // Réinitialise le compteur pour contourner le garde-fou et reproduire une collision.
    await db.update(sterilizers)
      .set({ currentCycleNumber: 157 })
      .where(eq(sterilizers.id, sterilizer.id))
      ;

    await assert.rejects(
      () => createCycle(db, userId, {
          cycleDate: '2026-07-29',
          cycleNumber: 158,
          sterilizerId: sterilizer.id,
          operatorId: operator.id,
          checklistValidated: true,
          items: [{ deviceId: turbine.id, quantity: 1 }],
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 409);
        assert.equal(err.code, 'CONFLICT');
        return true;
      },
    );

    assert.equal((await db.select().from(cycles)).length, cyclesBefore);
    assert.equal((await db.select().from(cycleItems)).length, itemsBefore);
    assert.equal((await db.select().from(sterilizedInstances)).length, instancesBefore);

    const [st] = await db
      .select()
      .from(sterilizers)
      .where(eq(sterilizers.id, sterilizer.id));
    assert.equal(st?.currentCycleNumber, 157);
  });
});
