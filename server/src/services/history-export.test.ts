/**
 * Tests — export documentaire de l’historique (noms, ZIP, index).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createTestDb } from '../db/test-db.js';
import { attachments, devices, operators, sterilizers } from '../db/schema.js';
import { sha256Hex } from '../storage/index.js';
import { addAttachments } from './attachments.js';
import { createCycle } from './cycles.js';
import {
  buildCycleFileStem,
  buildHistoryExportArchive,
  cleanupHistoryExportTempDir,
  isoDateToCompact,
  sanitizeFilenamePart,
  uniquifyOriginalFilename,
  uniquifyStem,
} from './history-export.js';

/** PNG 1×1 minimal (magic bytes valides). */
const PNG_1X1 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02,
  0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0x0f, 0x00, 0x00, 0x01, 0x01, 0x00, 0x05,
  0x18, 0xd8, 0x4e, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42,
  0x60, 0x82,
]);

describe('history-export helpers', () => {
  it('compacte une date ISO en AAAAMMJJ', async () => {
    assert.equal(isoDateToCompact('2026-08-04'), '20260804');
  });

  it('sanitize les caractères interdits du nom de fichier', async () => {
    assert.equal(sanitizeFilenamePart('Auto/clave:1*'), 'Auto-clave-1');
    assert.equal(sanitizeFilenamePart('  '), 'sterilisateur');
  });

  it('construit le stem date_nCycle_code-nom', async () => {
    assert.equal(
      buildCycleFileStem('2026-08-04', 158, 'S01', 'Autoclave 1'),
      '20260804_158_S01-Autoclave-1',
    );
  });

  it('déduplique les stems et noms d’origine', async () => {
    const stems = new Set<string>();
    assert.equal(uniquifyStem('a', stems), 'a');
    assert.equal(uniquifyStem('a', stems), 'a-2');
    const names = new Set<string>();
    assert.equal(uniquifyOriginalFilename('photo.jpg', names), 'photo.jpg');
    assert.equal(uniquifyOriginalFilename('photo.jpg', names), 'photo (2).jpg');
    assert.equal(
      uniquifyOriginalFilename('../secret.png', names),
      'secret.png',
    );
  });
});

describe('buildHistoryExportArchive', () => {
  it('produit un ZIP minimal (index.csv seul) sans aucun cycle', async () => {
    const { db, userId } = await createTestDb();
    const result = await buildHistoryExportArchive(db, userId);
    try {
      assert.match(result.filename, /^sterio-historique-\d{8}-\d{6}\.zip$/);
      const listing = execFileSync('unzip', ['-l', result.archivePath], {
        encoding: 'utf8',
      });
      assert.match(listing, /index\.csv/);
      assert.doesNotMatch(listing, /rapports\//);

      const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-hist-unz-'));
      try {
        execFileSync('unzip', [
          '-o',
          result.archivePath,
          'index.csv',
          '-d',
          extractDir,
        ]);
        const csv = fs.readFileSync(path.join(extractDir, 'index.csv'), 'utf8');
        assert.match(csv, /Date du cycle/);
        // En-tête seul : une seule ligne de données CSV (après BOM).
        const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
        assert.equal(lines.length, 1);
      } finally {
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
    } finally {
      cleanupHistoryExportTempDir(result.tempDir);
    }
  });

  it('inclut PDF, PJ au nom d’origine et index pour deux cycles', async () => {
    const { db, userId } = await createTestDb();
    const [device] = await db
      .insert(devices)
      .values({ userId, name: 'Pince', category: '', dluDays: 90 })
      .returning();
    const [sterilizer] = await db
      .insert(sterilizers)
      .values({ userId, name: 'Autoclave 1', shortCode: 'S01', currentCycleNumber: 0 })
      .returning();
    const [operator] = await db
      .insert(operators)
      .values({ userId, name: 'Alice' })
      .returning();

    const conforme = await createCycle(db, userId, {
      cycleDate: '2026-08-03',
      cycleNumber: 1,
      sterilizerId: sterilizer!.id,
      operatorId: operator!.id,
      checklistValidated: true,
      items: [{ deviceId: device!.id, quantity: 1 }],
    });

    await createCycle(db, userId, {
      cycleDate: '2026-08-04',
      cycleNumber: 2,
      sterilizerId: sterilizer!.id,
      operatorId: operator!.id,
      checklistValidated: false,
      nonconformityReason: 'Test Hélix échoué',
      items: [{ deviceId: device!.id, quantity: 1 }],
    });

    // Objet + SQL via le service métier (clé ADR 012). Le ZIP reste au
    // `original_filename` d’affichage, pas au nom stocké.
    await addAttachments(db, userId, conforme.id, [
      {
        originalFilename: 'photo-helix.jpg',
        mimeType: 'image/png',
        buffer: PNG_1X1,
      },
    ]);

    // Ligne SQL orpheline (objet absent) + pending : skip, comme l’ancien existsSync false.
    await db.insert(attachments).values([
      {
        userId,
        cycleId: conforme.id,
        originalFilename: 'absente.png',
        storedPath: `users/${userId}/cycles/${conforme.id}/attachments/999999/absente.png`,
        mimeType: 'image/png',
        sizeBytes: PNG_1X1.length,
        contentSha256: sha256Hex(PNG_1X1),
      },
      {
        userId,
        cycleId: conforme.id,
        originalFilename: 'pending.png',
        storedPath: 'pending:not-yet-uploaded',
        mimeType: 'image/png',
        sizeBytes: PNG_1X1.length,
        contentSha256: sha256Hex(PNG_1X1),
      },
    ]);

    const phases: string[] = [];
    const result = await buildHistoryExportArchive(db, userId, {
      onProgress: (p) => {
        phases.push(p.phase);
      },
    });

    try {
      const listing = execFileSync('unzip', ['-l', result.archivePath], {
        encoding: 'utf8',
      });
      assert.match(listing, /rapports\/20260803_1_S01-Autoclave-1\.pdf/);
      assert.match(listing, /rapports\/20260804_2_S01-Autoclave-1\.pdf/);
      assert.match(
        listing,
        /pieces-jointes\/20260803_1_S01-Autoclave-1\/photo-helix\.jpg/,
      );
      assert.doesNotMatch(listing, /absente\.png/);
      assert.doesNotMatch(listing, /pending\.png/);
      assert.match(listing, /index\.csv/);
      assert.ok(phases.includes('reports'));
      assert.ok(phases.includes('attachments'));
      assert.ok(phases.includes('zipping'));

      const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-hist-unz-'));
      try {
        execFileSync('unzip', ['-o', result.archivePath, '-d', extractDir]);
        const csv = fs.readFileSync(path.join(extractDir, 'index.csv'), 'utf8');
        assert.match(csv, /Conforme/);
        assert.match(csv, /Non conforme/);
        assert.match(csv, /pieces-jointes\/20260803_1_S01-Autoclave-1/);
        const pdfPath = path.join(
          extractDir,
          'rapports',
          '20260803_1_S01-Autoclave-1.pdf',
        );
        assert.ok(fs.existsSync(pdfPath));
        const pdfHead = fs.readFileSync(pdfPath).subarray(0, 4).toString('ascii');
        assert.equal(pdfHead, '%PDF');
        const pjPath = path.join(
          extractDir,
          'pieces-jointes',
          '20260803_1_S01-Autoclave-1',
          'photo-helix.jpg',
        );
        assert.ok(fs.existsSync(pjPath));
        assert.equal(fs.readFileSync(pjPath)[0], 0x89);
      } finally {
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
    } finally {
      cleanupHistoryExportTempDir(result.tempDir);
    }
  });
});
