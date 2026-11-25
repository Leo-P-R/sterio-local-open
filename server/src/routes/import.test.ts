/**
 * Tests — route POST /api/import (jalon Import I3).
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.js';
import { mountTestDatabase, unmountTestDatabase } from '../db/index.js';
import { createTestDb } from '../db/test-db.js';
import {
  acquireRestoreLock,
  releaseRestoreLock,
} from '../services/restore-lock.js';

/**
 * Construit un corps multipart/form-data minimal avec un champ fichier.
 */
function buildMultipartZipBody(
  fieldName: string,
  zipBuffer: Buffer,
  filename: string,
): { body: Buffer; contentType: string } {
  const boundary = '----sterio-import-test-boundary';
  const prefix = `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: application/zip\r\n\r\n`;
  const suffix = `\r\n--${boundary}--\r\n`;
  const body = Buffer.concat([
    Buffer.from(prefix),
    zipBuffer,
    Buffer.from(suffix),
  ]);
  return {
    body,
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('POST /api/import', () => {
  let testUserId: number;

  before(async () => {
    const { db, userId } = await createTestDb();
    testUserId = userId;
    mountTestDatabase(db);
  });

  after(async () => {
    await unmountTestDatabase();
  });

  it('refuse une requête multipart sans fichier archive', async () => {
    const app = await buildApp();
    const boundary = '----sterio-import-empty';
    const body = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="note"\r\n\r\npas de fichier\r\n--${boundary}--\r\n`,
    );

    const response = await app.inject({
      method: 'POST',
      url: '/api/import',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    });

    assert.equal(response.statusCode, 400);
    const json = response.json() as { error: { code: string; message: string } };
    assert.equal(json.error.code, 'VALIDATION_ERROR');
    assert.match(json.error.message, /archive/i);
  });

  it('refuse si une restauration est déjà en cours (503)', async () => {
    const app = await buildApp();
    acquireRestoreLock(testUserId);

    try {
      const { body, contentType } = buildMultipartZipBody(
        'archive',
        Buffer.from('contenu minimal'),
        'archive.zip',
      );

      const response = await app.inject({
        method: 'POST',
        url: '/api/import',
        headers: {
          'content-type': contentType,
        },
        payload: body,
      });

      assert.equal(response.statusCode, 503);
      const json = response.json() as { error: { code: string } };
      assert.equal(json.error.code, 'RESTORE_IN_PROGRESS');
    } finally {
      releaseRestoreLock(testUserId);
    }
  });

  it('refuse un ZIP invalide transmis via le champ archive (INVALID_ARCHIVE)', async () => {
    const app = await buildApp();
    const { body, contentType } = buildMultipartZipBody(
      'archive',
      Buffer.from('contenu non zip'),
      'archive.zip',
    );

    const response = await app.inject({
      method: 'POST',
      url: '/api/import',
      headers: {
        'content-type': contentType,
      },
      payload: body,
    });

    assert.equal(response.statusCode, 400);
    const json = response.json() as { error: { code: string } };
    assert.equal(json.error.code, 'INVALID_ARCHIVE');
  });
});
