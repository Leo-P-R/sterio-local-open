/**
 * Tests d'isolation multi-tenant (jalon S3) — cabinets A/B indépendants.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { LABEL_DEFAULT_CODE_TYPE } from '@sterio/shared';

import { exportAllTables } from '../db/dump.js';
import { mountTestDatabase, unmountTestDatabase } from '../db/index.js';
import { createTestDb, seedUser } from '../db/test-db.js';
import { seedWithConformingCycle } from '../db/test-seed-traceability.js';
import { operators } from '../db/schema.js';
import { AppError } from '../errors.js';
import { getStorage } from '../storage/index.js';
import { createDevice, getDeviceById, listDevices } from './devices.js';
import { listOperators } from './operators.js';
import { listSterilizers } from './sterilizers.js';
import { createCycle } from './cycles.js';
import {
  addAttachments,
  getAttachmentById,
  listAttachments,
} from './attachments.js';
import {
  buildExportArchive,
  cleanupExportTempDir,
} from './export.js';
import { restoreFromArchive } from './import.js';
import {
  getHistoryExportJobStatus,
  isHistoryExportRunning,
  resetHistoryExportJobsForTests,
  startHistoryExportJob,
} from './history-export-jobs.js';
import {
  getAppSettings,
  getUiPreferences,
  updateLabelDimensions,
  updateUiPreferences,
} from './settings.js';

/** PNG minimal pour les tests d'upload. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);

/** Attend qu'un job d'export historique soit prêt ou échoue. */
async function waitForHistoryExportReady(
  userId: number,
  jobId: string,
  maxAttempts = 80,
): Promise<void> {
  for (let i = 0; i < maxAttempts; i += 1) {
    const status = getHistoryExportJobStatus(userId, jobId);
    if (status.status === 'ready') {
      return;
    }
    if (status.status === 'failed') {
      throw new Error(`Job ${jobId} failed: ${status.error ?? 'unknown'}`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Job ${jobId} did not complete in time`);
}

describe('isolation multi-tenant A/B', () => {
  it('user B ne voit pas les ressources créées par user A', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);

    const deviceA = await createDevice(db, userA, {
      name: 'Dispositif A',
      category: 'Test',
      dluDays: 30,
    });
    const { sterilizer, operator, turbine } = await seedWithConformingCycle(db, userA);

    assert.equal((await listDevices(db, userB)).length, 0);
    assert.equal((await listOperators(db, userB)).length, 0);
    assert.equal((await listSterilizers(db, userB)).length, 0);

    await assert.rejects(
      () => getDeviceById(db, userB, deviceA.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );

    void sterilizer;
    void operator;
    void turbine;
  });

  it('user B ne peut pas référencer le stérilisateur / dispositif de A dans createCycle', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);
    const { sterilizer, operator, turbine } = await seedWithConformingCycle(db, userA);

    const [opB] = await db
      .insert(operators)
      .values({ userId: userB, name: 'Op B' })
      .returning();

    await assert.rejects(
      () =>
        createCycle(db, userB, {
          cycleDate: '2026-08-10',
          cycleNumber: 1,
          sterilizerId: sterilizer.id,
          operatorId: opB!.id,
          checklistValidated: true,
          items: [{ deviceId: turbine.id, quantity: 1 }],
        }),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
  });

  it('short_code S01 et même unique_id métier sans conflit inter-users', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);

    const seedA = await seedWithConformingCycle(db, userA);
    const seedB = await seedWithConformingCycle(db, userB);

    assert.equal(seedA.sterilizer.shortCode, 'S01');
    assert.equal(seedB.sterilizer.shortCode, 'S01');
    assert.equal(seedA.uniqueIds[0], seedB.uniqueIds[0]);
  });

  it('settings et préférences UI indépendants entre A et B', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);

    await updateLabelDimensions(db, userA, {
      labelWidthMm: 40,
      labelHeightMm: 60,
      labelCodeType: LABEL_DEFAULT_CODE_TYPE,
    });
    await updateUiPreferences(db, userA, { showArchivedDevices: true });

    const settingsA = await getAppSettings(db, userA);
    const prefsA = await getUiPreferences(db, userA);
    const prefsB = await getUiPreferences(db, userB);

    assert.equal(settingsA.labelWidthMm, 40);
    assert.equal(settingsA.labelHeightMm, 60);
    assert.equal(prefsA.showArchivedDevices, true);
    assert.equal(prefsB.showArchivedDevices, false);
  });

  it('exports historique concurrents : jobs distincts, pas de fuite inter-users', async () => {
    resetHistoryExportJobsForTests();
    const { db } = await createTestDb();
    mountTestDatabase(db);

    try {
      const userA = await seedUser(db);
      const userB = await seedUser(db);

      await seedWithConformingCycle(db, userA);

      const jobA = startHistoryExportJob(userA);
      const jobB = startHistoryExportJob(userB);

      assert.notEqual(jobA.jobId, jobB.jobId);
      assert.ok(isHistoryExportRunning(userA));
      assert.ok(isHistoryExportRunning(userB));

      await waitForHistoryExportReady(userA, jobA.jobId);
      await waitForHistoryExportReady(userB, jobB.jobId);

      assert.throws(
        () => getHistoryExportJobStatus(userB, jobA.jobId),
        (err: unknown) => err instanceof AppError && err.statusCode === 404,
      );
    } finally {
      resetHistoryExportJobsForTests();
      await unmountTestDatabase();
    }
  });

  it('addAttachments refuse un cycle d’un autre cabinet', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);
    const { cycle } = await seedWithConformingCycle(db, userA);

    await assert.rejects(
      () =>
        addAttachments(db, userB, cycle.id, [
          {
            originalFilename: 'intrus.png',
            mimeType: 'image/png',
            buffer: PNG_BYTES,
          },
        ]),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );

    assert.equal((await listAttachments(db, userA, cycle.id)).length, 0);
    await assert.rejects(
      () => listAttachments(db, userB, cycle.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
  });

  it('restore de A ne doit pas écraser les PJ du cabinet B (ZIP forgé)', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);

    await seedWithConformingCycle(db, userA);
    const { cycle: cycleB } = await seedWithConformingCycle(db, userB);
    const cycleBId = cycleB.id;

    const [createdB] = await addAttachments(db, userB, cycleBId, [
      {
        originalFilename: 'secret.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    const storedB = await getAttachmentById(db, userB, createdB!.id);

    const exportA = await buildExportArchive(userA, { db });

    const forgedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-forged-'));
    execFileSync('unzip', ['-o', exportA.archivePath, '-d', forgedDir]);
    const forgedCycleDir = path.join(forgedDir, 'attachments', String(cycleBId));
    fs.mkdirSync(forgedCycleDir, { recursive: true });
    fs.writeFileSync(path.join(forgedCycleDir, 'malicious.txt'), 'attaque');

    const forgedZip = path.join(os.tmpdir(), `iso-forged-${Date.now()}.zip`);
    execFileSync('zip', ['-r', forgedZip, '.'], { cwd: forgedDir });

    try {
      await restoreFromArchive(forgedZip, userA, { db });

      const stillB = await getStorage().getBuffer(storedB.storedPath);
      assert.deepEqual(stillB, PNG_BYTES);
      assert.ok(storedB.storedPath.startsWith(`users/${userB}/`));
    } finally {
      cleanupExportTempDir(exportA.tempDir);
      fs.rmSync(forgedDir, { recursive: true, force: true });
      fs.rmSync(forgedZip, { force: true });
    }
  });

  it('export ZIP de A sans données de B ; restore de A ne supprime pas B', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);

    await createDevice(db, userA, {
      name: 'Unique-A-export',
      category: 'X',
      dluDays: 10,
    });
    await createDevice(db, userB, {
      name: 'Unique-B-secret',
      category: 'Y',
      dluDays: 20,
    });

    const seedA = await seedWithConformingCycle(db, userA);
    const seedB = await seedWithConformingCycle(db, userB);
    await addAttachments(db, userA, seedA.cycle.id, [
      {
        originalFilename: 'photo-a.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    const [createdB] = await addAttachments(db, userB, seedB.cycle.id, [
      {
        originalFilename: 'secret-b.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    const storedB = await getAttachmentById(db, userB, createdB!.id);

    const exportA = await buildExportArchive(userA, { db });

    try {
      const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-unz-'));
      execFileSync('unzip', ['-o', exportA.archivePath, '-d', extractDir]);
      const data = JSON.parse(
        fs.readFileSync(path.join(extractDir, 'data.json'), 'utf8'),
      ) as { devices: { name: string }[] };

      const names = data.devices.map((d) => d.name);
      assert.ok(names.includes('Unique-A-export'));
      assert.ok(!names.includes('Unique-B-secret'));
      fs.rmSync(extractDir, { recursive: true, force: true });

      await restoreFromArchive(exportA.archivePath, userA, { db });

      const dumpB = await exportAllTables(db, userB);
      const deviceNamesB = dumpB.devices.map((d) => String((d as { name: string }).name));
      assert.ok(deviceNamesB.includes('Unique-B-secret'));

      const stillB = await getStorage().getBuffer(storedB.storedPath);
      assert.deepEqual(
        stillB,
        PNG_BYTES,
        'restore de A ne doit pas effacer les objets du cabinet B',
      );

      const dumpA = await exportAllTables(db, userA);
      assert.ok(dumpA.attachments.length >= 1);
      const restoredPath = String(
        (dumpA.attachments[0] as { storedPath: string }).storedPath,
      );
      assert.match(restoredPath, /^users\/\d+\/cycles\/\d+\/attachments\/\d+\//);
      assert.ok(restoredPath.startsWith(`users/${userA}/`));
    } finally {
      cleanupExportTempDir(exportA.tempDir);
    }
  });
});
