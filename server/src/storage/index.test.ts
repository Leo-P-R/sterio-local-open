/**
 * Tests du singleton de stockage disque.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import {
  configureLocalStorage,
  getStorage,
  LocalObjectStorage,
  resetStorageForTests,
} from './index.js';

after(() => {
  resetStorageForTests();
});

describe('configureLocalStorage / getStorage', () => {
  it('refuse getStorage tant que rien n’est configuré', () => {
    resetStorageForTests();
    assert.throws(
      () => getStorage(),
      (error: unknown) =>
        error instanceof Error && error.message === 'Le stockage local n’est pas configuré.',
    );
  });

  it('pose un driver disque et le réutilise', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-storage-factory-'));
    const storage = configureLocalStorage(rootDir);
    assert.ok(storage instanceof LocalObjectStorage);
    assert.equal(getStorage(), storage);

    await storage.put({ key: 'users/1/note.txt', body: Buffer.from('bonjour') });
    assert.deepEqual(await getStorage().getBuffer('users/1/note.txt'), Buffer.from('bonjour'));

    resetStorageForTests();
    assert.throws(() => getStorage(), /n’est pas configuré/);

    const again = configureLocalStorage(rootDir);
    assert.ok(again instanceof LocalObjectStorage);
    assert.notEqual(again, storage);
    assert.deepEqual(await again.getBuffer('users/1/note.txt'), Buffer.from('bonjour'));
  });
});
