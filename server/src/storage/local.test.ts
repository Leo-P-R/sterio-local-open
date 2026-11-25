/**
 * Tests du driver disque : put/get/delete + isolation de préfixe users/1 vs users/11.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { LocalObjectStorage } from './local.js';
import { CANARY_OBJECT_KEY, StorageNotFoundError } from './types.js';

const TMP_ROOTS: string[] = [];

after(() => {
  for (const root of TMP_ROOTS) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function makeStorage(): LocalObjectStorage {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-storage-local-'));
  TMP_ROOTS.push(root);
  return new LocalObjectStorage(root);
}

async function readStreamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe('LocalObjectStorage', () => {
  it('put / getBuffer / getStream / deleteObject', async () => {
    const storage = makeStorage();
    const key = 'users/1/cycles/2/attachments/3/photo.png';
    const body = Buffer.from('contenu-pj');
    await storage.put({ key, body, contentType: 'image/png' });
    assert.deepEqual(await storage.getBuffer(key), body);
    const streamed = await readStreamToBuffer(await storage.getStream(key));
    assert.deepEqual(streamed, body);
    await storage.deleteObject(key);
    await assert.rejects(() => storage.getBuffer(key), (err: unknown) => {
      assert.ok(err instanceof StorageNotFoundError);
      assert.equal(err.name, 'StorageNotFoundError');
      return true;
    });
  });

  it("deletePrefix('users/1/') ne touche pas users/11/", async () => {
    const storage = makeStorage();
    const keyUser1 = 'users/1/cycles/1/attachments/1/a.png';
    const keyUser11 = 'users/11/cycles/1/attachments/1/b.png';
    await storage.put({ key: keyUser1, body: Buffer.from('un') });
    await storage.put({ key: keyUser11, body: Buffer.from('onze') });
    await storage.deletePrefix('users/1/');
    await assert.rejects(() => storage.getBuffer(keyUser1), StorageNotFoundError);
    assert.deepEqual(await storage.getBuffer(keyUser11), Buffer.from('onze'));
  });

  it('canary app-health/canary : put / get / delete', async () => {
    const storage = makeStorage();
    await storage.put({ key: CANARY_OBJECT_KEY, body: Buffer.from('ok') });
    assert.deepEqual(await storage.getBuffer(CANARY_OBJECT_KEY), Buffer.from('ok'));
    await storage.deleteObject(CANARY_OBJECT_KEY);
    await assert.rejects(() => storage.getBuffer(CANARY_OBJECT_KEY), StorageNotFoundError);
  });

  it('objet absent → StorageNotFoundError', async () => {
    const storage = makeStorage();
    await assert.rejects(
      () => storage.getBuffer('users/1/cycles/1/attachments/1/missing.png'),
      StorageNotFoundError,
    );
    await assert.rejects(
      () => storage.getStream('users/1/cycles/1/attachments/1/missing.png'),
      StorageNotFoundError,
    );
    await storage.deleteObject('users/1/cycles/1/attachments/1/missing.png');
  });

  it('rejette une clé avec `..`', async () => {
    const storage = makeStorage();
    await assert.rejects(
      () => storage.put({ key: 'users/1/../secret', body: Buffer.from('x') }),
      /traversée/,
    );
  });
});
