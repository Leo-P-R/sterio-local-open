/**
 * Tests — import / restauration ZIP SaaS Postgres (binaires via storage).
 */

import assert from 'node:assert/strict';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { eq } from 'drizzle-orm';
import { LABEL_DEFAULT_HEIGHT_MM, LABEL_DEFAULT_WIDTH_MM } from '@sterio/shared';
import { ZipArchive } from 'archiver';

import { createTestDb, seedUser } from '../db/test-db.js';
import { cycles, settings } from '../db/schema.js';
import { AppError } from '../errors.js';
import { getStorage, StorageNotFoundError } from '../storage/index.js';
import { addAttachments, getAttachmentById, listAttachments } from './attachments.js';
import {
  buildExportArchive,
  cleanupExportTempDir,
  SAAS_EXPORT_MANIFEST,
} from './export.js';
import { restoreFromArchive } from './import.js';

const PNG_1X1 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02,
  0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0x0f, 0x00, 0x00, 0x01, 0x01, 0x00, 0x05,
  0x18, 0xd8, 0x4e, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
  0x60, 0x82,
]);

const OBJECT_KEY_RE = /^users\/\d+\/cycles\/\d+\/attachments\/\d+\//;

async function buildZipWithoutDatabase(zipPath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(zipPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });
    output.on('close', () => resolve());
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);
    archive.append('placeholder', { name: 'attachments/.keep' });
    void archive.finalize();
  });
}

describe('restoreFromArchive', () => {
  it('round-trip export → restore : settings et PNG restaurés sous une nouvelle clé', async () => {
    const { db } = await createTestDb();
    const sourceUserId = await seedUser(db);
    const targetUserId = await seedUser(db);

    const [seeded] = await db
      .select({
        labelWidthMm: settings.labelWidthMm,
        labelHeightMm: settings.labelHeightMm,
      })
      .from(settings)
      .where(eq(settings.userId, sourceUserId));

    const { seedCatalog } = await import('../db/test-seed.js');
    const { sterilizer, operator, turbine } = await seedCatalog(db, sourceUserId);
    const cycle = await (await import('./cycles.js')).createCycle(db, sourceUserId, {
      cycleDate: '2026-08-01',
      cycleNumber: 158,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const [sourceAtt] = await addAttachments(db, sourceUserId, cycle.id, [
      {
        originalFilename: 'test-photo.png',
        mimeType: 'image/png',
        buffer: PNG_1X1,
      },
    ]);
    assert.ok(sourceAtt);
    const sourceStored = await getAttachmentById(db, sourceUserId, sourceAtt.id);

    const { seedCatalog: seedCatalogTarget } = await import('../db/test-seed.js');
    const targetCatalog = await seedCatalogTarget(db, targetUserId);
    const targetCycle = await (await import('./cycles.js')).createCycle(
      db,
      targetUserId,
      {
        cycleDate: '2026-07-01',
        cycleNumber: 158,
        sterilizerId: targetCatalog.sterilizer.id,
        operatorId: targetCatalog.operator.id,
        checklistValidated: true,
        items: [{ deviceId: targetCatalog.turbine.id, quantity: 1 }],
      },
    );
    const [staleAtt] = await addAttachments(db, targetUserId, targetCycle.id, [
      {
        originalFilename: 'old-photo.png',
        mimeType: 'image/png',
        buffer: PNG_1X1,
      },
    ]);
    const staleStored = await getAttachmentById(db, targetUserId, staleAtt!.id);

    const exportResult = await buildExportArchive(sourceUserId, { db });

    await db
      .update(settings)
      .set({ labelWidthMm: 99 })
      .where(eq(settings.userId, sourceUserId));

    try {
      await restoreFromArchive(exportResult.archivePath, targetUserId, { db });

      const [row] = await db
        .select({
          w: settings.labelWidthMm,
          h: settings.labelHeightMm,
        })
        .from(settings)
        .where(eq(settings.userId, targetUserId));

      assert.equal(row!.w, LABEL_DEFAULT_WIDTH_MM);
      assert.equal(row!.h, LABEL_DEFAULT_HEIGHT_MM);
      assert.equal(row!.w, seeded!.labelWidthMm);

      const [restoredCycle] = await db
        .select({ id: cycles.id })
        .from(cycles)
        .where(eq(cycles.userId, targetUserId));
      assert.ok(restoredCycle);

      const listed = await listAttachments(db, targetUserId, restoredCycle.id);
      assert.equal(listed.length, 1);
      const restored = await getAttachmentById(db, targetUserId, listed[0]!.id);
      assert.match(restored.storedPath, OBJECT_KEY_RE);
      assert.ok(
        restored.storedPath.startsWith(`users/${targetUserId}/cycles/`),
      );
      assert.notEqual(restored.storedPath, sourceStored.storedPath);

      const reread = await getStorage().getBuffer(restored.storedPath);
      assert.deepEqual(reread, PNG_1X1);

      await assert.rejects(
        () => getStorage().getBuffer(staleStored.storedPath),
        (err: unknown) => err instanceof StorageNotFoundError,
      );

      const sourceStillThere = await getStorage().getBuffer(sourceStored.storedPath);
      assert.deepEqual(sourceStillThere, PNG_1X1);
    } finally {
      cleanupExportTempDir(exportResult.tempDir);
    }
  });

  it('refuse une archive ZIP sans manifest/data (INVALID_ARCHIVE)', async () => {
    const zipPath = path.join(os.tmpdir(), `sterio-no-db-${Date.now()}.zip`);

    try {
      await buildZipWithoutDatabase(zipPath);
      const { db, userId } = await createTestDb();

      await assert.rejects(
        () => restoreFromArchive(zipPath, userId, { db }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, 'INVALID_ARCHIVE');
          return true;
        },
      );
    } finally {
      if (fs.existsSync(zipPath)) {
        fs.rmSync(zipPath, { force: true });
      }
    }
  });

  it('refuse une archive v1 SQLite contenant sterio.db (INVALID_ARCHIVE)', async () => {
    const zipPath = path.join(os.tmpdir(), `sterio-sqlite-${Date.now()}.zip`);

    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(zipPath);
      const archive = new ZipArchive({ zlib: { level: 9 } });
      output.on('close', () => resolve());
      output.on('error', reject);
      archive.on('error', reject);
      archive.pipe(output);
      archive.append('fake sqlite', { name: 'sterio.db' });
      void archive.finalize();
    });

    const { db, userId } = await createTestDb();

    await assert.rejects(
      () => restoreFromArchive(zipPath, userId, { db }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'INVALID_ARCHIVE');
        assert.match(error.message, /SQLite|greenfield/i);
        return true;
      },
    );

    fs.rmSync(zipPath, { force: true });
  });

  it('refuse un fichier corrompu ou non-ZIP (INVALID_ARCHIVE)', async () => {
    const corruptPath = path.join(os.tmpdir(), `sterio-corrupt-${Date.now()}.bin`);
    fs.writeFileSync(corruptPath, 'contenu non zip');
    const { db, userId } = await createTestDb();

    try {
      await assert.rejects(
        () => restoreFromArchive(corruptPath, userId, { db }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, 'INVALID_ARCHIVE');
          return true;
        },
      );
    } finally {
      fs.rmSync(corruptPath, { force: true });
    }
  });

  it('rollback le filet de sécurité si data.json est invalide', async () => {
    const { db: targetDb, userId: targetUserId } = await createTestDb();

    await targetDb
      .update(settings)
      .set({ labelWidthMm: 77 })
      .where(eq(settings.userId, targetUserId));

    const zipPath = path.join(os.tmpdir(), `sterio-bad-data-${Date.now()}.zip`);
    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(zipPath);
      const archive = new ZipArchive({ zlib: { level: 9 } });
      output.on('close', () => resolve());
      output.on('error', reject);
      archive.on('error', reject);
      archive.pipe(output);
      archive.append(JSON.stringify(SAAS_EXPORT_MANIFEST), { name: 'manifest.json' });
      archive.append('{ invalid json', { name: 'data.json' });
      archive.append('', { name: 'attachments/.keep' });
      void archive.finalize();
    });

    try {
      await assert.rejects(
        () => restoreFromArchive(zipPath, targetUserId, { db: targetDb }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          return true;
        },
      );

      const [row] = await targetDb
        .select({ w: settings.labelWidthMm })
        .from(settings)
        .where(eq(settings.userId, targetUserId));
      assert.equal(row!.w, 77);
    } finally {
      fs.rmSync(zipPath, { force: true });
    }
  });
});
