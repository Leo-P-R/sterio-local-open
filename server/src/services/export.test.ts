/**
 * Tests — export ZIP SaaS (dump Postgres JSON + pièces jointes via storage).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { eq } from 'drizzle-orm';
import { LABEL_DEFAULT_HEIGHT_MM, LABEL_DEFAULT_WIDTH_MM } from '@sterio/shared';

import { createTestDb } from '../db/test-db.js';
import { settings } from '../db/schema.js';
import { sha256Hex } from '../storage/index.js';
import { addAttachments } from './attachments.js';
import {
  buildExportArchive,
  cleanupExportTempDir,
  SAAS_EXPORT_MANIFEST,
} from './export.js';

const PNG_1X1 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02,
  0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0x0f, 0x00, 0x00, 0x01, 0x01, 0x00, 0x05,
  0x18, 0xd8, 0x4e, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
  0x60, 0x82,
]);

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

describe('buildExportArchive', () => {
  it('produit un ZIP contenant manifest.json, data.json et un PNG joint', async () => {
    const { db, userId } = await createTestDb();
    const { seedCatalog } = await import('../db/test-seed.js');
    const { sterilizer, operator, turbine } = await seedCatalog(db, userId);
    const cycle = await (await import('../services/cycles.js')).createCycle(db, userId, {
      cycleDate: '2026-08-01',
      cycleNumber: 158,
      sterilizerId: sterilizer.id,
      operatorId: operator.id,
      checklistValidated: true,
      items: [{ deviceId: turbine.id, quantity: 1 }],
    });

    const [seeded] = await db
      .select({
        labelWidthMm: settings.labelWidthMm,
        labelHeightMm: settings.labelHeightMm,
      })
      .from(settings)
      .where(eq(settings.userId, userId));

    await addAttachments(db, userId, cycle.id, [
      {
        originalFilename: 'test-photo.png',
        mimeType: 'image/png',
        buffer: PNG_1X1,
      },
    ]);

    const result = await buildExportArchive(userId, { db });

    try {
      assert.ok(fs.existsSync(result.archivePath));
      assert.match(result.filename, /^sterio-export-\d{8}-\d{6}\.zip$/);

      const listing = execFileSync('unzip', ['-l', result.archivePath], {
        encoding: 'utf8',
      });
      assert.match(listing, /manifest\.json/);
      assert.match(listing, /data\.json/);
      assert.match(listing, new RegExp(`attachments/${cycle.id}/[^\\s]+\\.png`));
      assert.doesNotMatch(listing, /sterio\.db/);

      const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-unz-'));
      try {
        execFileSync('unzip', ['-o', result.archivePath, '-d', extractDir]);

        const manifest = JSON.parse(
          fs.readFileSync(path.join(extractDir, 'manifest.json'), 'utf8'),
        );
        assert.deepEqual(manifest, SAAS_EXPORT_MANIFEST);

        const data = JSON.parse(
          fs.readFileSync(path.join(extractDir, 'data.json'), 'utf8'),
        );
        assert.ok(Array.isArray(data.settings));
        const row = data.settings.find((s: { userId: number }) => s.userId === userId);
        assert.equal(row.labelWidthMm, LABEL_DEFAULT_WIDTH_MM);
        assert.equal(row.labelHeightMm, LABEL_DEFAULT_HEIGHT_MM);
        assert.equal(row.labelWidthMm, seeded!.labelWidthMm);

        assert.ok(Array.isArray(data.attachments));
        assert.equal(data.attachments.length, 1);
        const att = data.attachments[0] as {
          storedPath: string;
          contentSha256: string;
        };
        assert.match(att.contentSha256, SHA256_HEX_RE);
        assert.equal(att.contentSha256, sha256Hex(PNG_1X1));
        assert.match(att.storedPath, /^users\//);

        const basename = att.storedPath.split('/').pop()!;
        const pngBytes = fs.readFileSync(
          path.join(extractDir, `attachments/${cycle.id}/${basename}`),
        );
        assert.equal(pngBytes[0], 0x89);
        assert.deepEqual(pngBytes, PNG_1X1);
      } finally {
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
    } finally {
      cleanupExportTempDir(result.tempDir);
    }
  });

  it('inclut attachments/.keep si le cabinet n’a pas de pièce jointe', async () => {
    const { db, userId } = await createTestDb();

    const result = await buildExportArchive(userId, { db });

    try {
      const listing = execFileSync('unzip', ['-l', result.archivePath], {
        encoding: 'utf8',
      });
      assert.match(listing, /manifest\.json/);
      assert.match(listing, /data\.json/);
      assert.match(listing, /attachments\/\.keep/);
    } finally {
      cleanupExportTempDir(result.tempDir);
    }
  });
});
