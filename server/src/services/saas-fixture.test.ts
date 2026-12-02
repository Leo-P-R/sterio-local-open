/**
 * Fixture d'export réel et contrat du manifeste.
 *
 * Le fichier `server/test-fixtures/saas-export-v1.zip` doit être présent
 * dans le dépôt. S'il est absent, le test échoue : on n'en fabrique pas
 * un autre. L'import doit retrouver un cycle conforme, un cycle non
 * conforme, une pièce jointe lisible et un dossier de traçabilité.
 * L'export produit ensuite a le même manifeste, les mêmes tables et les
 * mêmes noms de colonnes (les ids peuvent différer).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { eq } from 'drizzle-orm';

import { createTestDb } from '../db/test-db.js';
import { attachments, cycles, traceabilityDossiers } from '../db/schema.js';
import { getStorage } from '../storage/index.js';
import {
  buildExportArchive,
  cleanupExportTempDir,
  SAAS_EXPORT_MANIFEST,
} from './export.js';
import { restoreFromArchive } from './import.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.resolve(__dirname, '../../test-fixtures/saas-export-v1.zip');

const MISSING_FIXTURE =
  `Fixture absente : ${FIXTURE_PATH}. ` +
  'Le fichier server/test-fixtures/saas-export-v1.zip doit être présent dans le dépôt. Ce test ne génère pas d’archive de remplacement.';

function assertFixturePresent(): void {
  assert.ok(fs.existsSync(FIXTURE_PATH), MISSING_FIXTURE);
}

function readZipText(entry: string): string {
  return execFileSync('unzip', ['-p', FIXTURE_PATH, entry], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function columnNamesByTable(data: Record<string, unknown>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [table, rows] of Object.entries(data)) {
    const keys = new Set<string>();
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row && typeof row === 'object') {
          for (const key of Object.keys(row as Record<string, unknown>)) {
            keys.add(key);
          }
        }
      }
    }
    out[table] = [...keys].sort();
  }
  return out;
}

describe('fixture d’archive v1', () => {
  it('importe cycles, pièce jointe et dossier de traçabilité', async () => {
    assertFixturePresent();
    const { db, userId } = await createTestDb();
    await restoreFromArchive(FIXTURE_PATH, userId, { db });

    const cycleRows = await db.select().from(cycles).where(eq(cycles.userId, userId));
    assert.ok(cycleRows.some((row) => row.status === 'conforme'));
    assert.ok(cycleRows.some((row) => row.status === 'non_conforme'));

    const attachmentRows = await db
      .select()
      .from(attachments)
      .where(eq(attachments.userId, userId));
    assert.ok(attachmentRows.length >= 1);
    const body = await getStorage().getBuffer(attachmentRows[0]!.storedPath);
    assert.ok(body.byteLength > 0);

    const dossiers = await db
      .select()
      .from(traceabilityDossiers)
      .where(eq(traceabilityDossiers.userId, userId));
    assert.ok(dossiers.length >= 1);
  });

  it('réexporte le même manifeste, les mêmes tables et les mêmes colonnes', async () => {
    assertFixturePresent();
    const fixtureManifest = JSON.parse(readZipText('manifest.json')) as {
      engine?: string;
      format?: string;
    };
    const fixtureData = JSON.parse(readZipText('data.json')) as Record<string, unknown>;

    const { db, userId } = await createTestDb();
    await restoreFromArchive(FIXTURE_PATH, userId, { db });
    const exported = await buildExportArchive(userId, { db });

    try {
      const manifest = JSON.parse(readExported(exported.archivePath, 'manifest.json')) as {
        engine: string;
        format: string;
      };
      const data = JSON.parse(readExported(exported.archivePath, 'data.json')) as Record<
        string,
        unknown
      >;

      assert.equal(manifest.engine, 'postgres');
      assert.equal(manifest.format, 'sterio-saas-v1');
      assert.deepEqual(manifest, fixtureManifest);
      assert.deepEqual(manifest, SAAS_EXPORT_MANIFEST);

      assert.deepEqual(Object.keys(data).sort(), Object.keys(fixtureData).sort());
      assert.deepEqual(columnNamesByTable(data), columnNamesByTable(fixtureData));
    } finally {
      cleanupExportTempDir(exported.tempDir);
    }
  });
});

function readExported(archivePath: string, entry: string): string {
  return execFileSync('unzip', ['-p', archivePath, entry], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}
