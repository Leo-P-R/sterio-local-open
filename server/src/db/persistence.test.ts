/**
 * La base sur disque survit à une fermeture propre.
 * Même fonction d'ouverture que le démarrage.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { openPersistentDatabase, readEmbeddedPgliteVersion } from './index.js';
import { users } from './schema.js';
import { TEST_MIGRATIONS_DIR } from './test-db.js';

describe('persistance PGlite', () => {
  it('retrouve la ligne après fermeture et réouverture, sans réécrire VERSION.json', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-persist-'));
    const versionPath = path.join(dataDir, 'VERSION.json');

    const first = await openPersistentDatabase({
      dataDir,
      migrationsDir: TEST_MIGRATIONS_DIR,
      appVersion: '1.2.3',
    });
    await first.db.insert(users).values({});
    const before = await first.db.select({ id: users.id }).from(users);
    assert.equal(before.length, 1);
    const versionBytes = fs.readFileSync(versionPath);
    await first.close();

    const second = await openPersistentDatabase({
      dataDir,
      migrationsDir: TEST_MIGRATIONS_DIR,
      appVersion: '9.9.9-autre-appli',
    });
    try {
      const after = await second.db.select({ id: users.id }).from(users);
      assert.deepEqual(after, before);
      assert.deepEqual(fs.readFileSync(versionPath), versionBytes);

      const document = JSON.parse(versionBytes.toString('utf8')) as {
        pglite: string;
        app: string;
      };
      assert.equal(document.pglite, readEmbeddedPgliteVersion());
      assert.equal(document.app, '1.2.3');
    } finally {
      await second.close();
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  });
});
