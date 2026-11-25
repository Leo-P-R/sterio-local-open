/**
 * Copie brute de pgdata avant un changement de version d’application.
 * La base est fermée. VERSION.json n’est pas réécrit. pgdata/ n’est pas supprimé.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { eq } from 'drizzle-orm';

import { readWorkstationDocument } from '../desktop/workstation-file.js';
import { openPersistentDatabase } from './index.js';
import { devices } from './schema.js';
import { TEST_MIGRATIONS_DIR } from './test-db.js';
import { ensureLocalUser } from './users.js';
import { createDevice } from '../services/devices.js';

function snapshot(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        out.push(`dir:${relative}`);
        walk(full);
      } else if (entry.isFile()) {
        const hash = createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        out.push(`file:${relative}:${hash}`);
      }
    }
  };
  walk(dir);
  return out.sort();
}

function realDirectories(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

describe('copie avant mise à jour d’application', { timeout: 300_000 }, () => {
  it('copie la base fermée, garde deux dossiers, et ne recrée pas la copie de la même version', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-safety-'));
    const versionPath = path.join(dataDir, 'VERSION.json');
    const pgdata = path.join(dataDir, 'pgdata');

    try {
      const first = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: '1.0.0',
      });
      const userId = await ensureLocalUser(first.db);
      await createDevice(first.db, userId, { name: 'Turbine conservée', dluDays: 30 });
      await first.close();

      const versionBytes = fs.readFileSync(versionPath);
      const markerPath = path.join(pgdata, 'PG_VERSION');
      assert.equal(
        fs.existsSync(markerPath),
        true,
        `PG_VERSION absent : ${fs.readdirSync(pgdata).join(', ')}`,
      );
      const marker = fs.readFileSync(markerPath);

      const second = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: '2.0.0',
      });
      try {
        assert.deepEqual(
          fs.readFileSync(path.join(dataDir, 'avant-mise-a-jour', '1.0.0', 'PG_VERSION')),
          marker,
        );
        assert.deepEqual(fs.readFileSync(versionPath), versionBytes);
        const rows = await second.db
          .select({ name: devices.name })
          .from(devices)
          .where(eq(devices.userId, userId));
        assert.deepEqual(rows.map((row) => row.name), ['Turbine conservée']);
      } finally {
        await second.close();
      }

      const sentinel = path.join(dataDir, 'avant-mise-a-jour', '1.0.0', 'SENTINELLE');
      fs.writeFileSync(sentinel, 'reste');
      fs.writeFileSync(path.join(dataDir, 'avant-mise-a-jour', 'ne-pas-effacer.txt'), 'note');
      fs.mkdirSync(path.join(dataDir, 'avant-mise-a-jour', 'manuel'));

      const same = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: '2.0.0',
      });
      await same.close();
      assert.equal(fs.readFileSync(sentinel, 'utf8'), 'reste');
      assert.deepEqual(realDirectories(path.join(dataDir, 'avant-mise-a-jour')), ['1.0.0', 'manuel']);

      const third = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: '3.0.0',
      });
      await third.close();
      const fourth = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: '4.0.0',
      });
      try {
        assert.deepEqual(realDirectories(path.join(dataDir, 'avant-mise-a-jour')), [
          '2.0.0',
          '3.0.0',
          'manuel',
        ]);
        assert.equal(fs.existsSync(path.join(dataDir, 'avant-mise-a-jour', '1.0.0')), false);
        assert.equal(fs.readFileSync(path.join(dataDir, 'avant-mise-a-jour', 'ne-pas-effacer.txt'), 'utf8'), 'note');
        assert.equal(fs.existsSync(pgdata), true);
        assert.deepEqual(fs.readFileSync(versionPath), versionBytes);
        const rows = await fourth.db
          .select({ name: devices.name })
          .from(devices)
          .where(eq(devices.userId, userId));
        assert.deepEqual(rows.map((row) => row.name), ['Turbine conservée']);
        const document = readWorkstationDocument(dataDir);
        assert.equal(document.launchedAppVersion, '4.0.0');
        assert.equal(Array.isArray(document.safetyCopies) && document.safetyCopies.length === 2, true);
      } finally {
        await fourth.close();
      }
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  });

  it('n’ouvre pas la base et ne change pas la version si la copie échoue', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-safety-fail-'));
    const versionPath = path.join(dataDir, 'VERSION.json');
    const pgdata = path.join(dataDir, 'pgdata');

    try {
      const first = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: '1.0.0',
      });
      await first.close();
      const versionBytes = fs.readFileSync(versionPath);
      const before = snapshot(pgdata);
      fs.writeFileSync(path.join(dataDir, 'avant-mise-a-jour'), 'pas un dossier');

      await assert.rejects(
        () =>
          openPersistentDatabase({
            dataDir,
            migrationsDir: TEST_MIGRATIONS_DIR,
            appVersion: '2.0.0',
          }),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /n’ouvrira pas/);
          assert.match(error.message, /Aucune donnée n’a été modifiée/);
          return true;
        },
      );

      assert.deepEqual(fs.readFileSync(versionPath), versionBytes);
      assert.deepEqual(snapshot(pgdata), before);
      assert.equal(readWorkstationDocument(dataDir).launchedAppVersion, '1.0.0');
      assert.equal(fs.statSync(path.join(dataDir, 'avant-mise-a-jour')).isFile(), true);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  });

  it('ne suit pas un lien à la place du dossier de copies', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-safety-link-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-safety-dehors-'));
    const versionPath = path.join(dataDir, 'VERSION.json');
    const pgdata = path.join(dataDir, 'pgdata');
    const link = path.join(dataDir, 'avant-mise-a-jour');

    try {
      const first = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: '1.0.0',
      });
      await first.close();
      const versionBytes = fs.readFileSync(versionPath);
      const before = snapshot(pgdata);
      fs.symlinkSync(outside, link);

      await assert.rejects(
        () =>
          openPersistentDatabase({
            dataDir,
            migrationsDir: TEST_MIGRATIONS_DIR,
            appVersion: '2.0.0',
          }),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /n’ouvrira pas/);
          return true;
        },
      );

      assert.deepEqual(fs.readdirSync(outside), []);
      assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
      assert.deepEqual(fs.readFileSync(versionPath), versionBytes);
      assert.deepEqual(snapshot(pgdata), before);
      assert.equal(readWorkstationDocument(dataDir).launchedAppVersion, '1.0.0');
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
