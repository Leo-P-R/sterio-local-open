/**
 * Boucle locale : hôte et origine des mutations.
 * Les tests `inject` passent par `localhost` et sans en-tête Origin.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildApp } from './app.js';
import { mountTestDatabase, unmountTestDatabase } from './db/index.js';
import { createTestDb } from './db/test-db.js';

describe('gardes hôte et origine', () => {
  it('accepte l’absence d’Origin et refuse un hôte ou une origine étrangers', async () => {
    const { db } = await createTestDb();
    mountTestDatabase(db);
    const app = await buildApp({
      extraAllowedOrigins: ['http://127.0.0.1:5173', 'http://localhost:5173'],
    });

    try {
      const foreignHost = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { host: 'evil.example' },
      });
      assert.equal(foreignHost.statusCode, 403);
      assert.match(foreignHost.json().error.message as string, /cet ordinateur/);

      const foreignOrigin = await app.inject({
        method: 'POST',
        url: '/api/devices',
        headers: {
          origin: 'http://evil.example',
          'content-type': 'application/json',
        },
        payload: {},
      });
      assert.equal(foreignOrigin.statusCode, 403);
      assert.match(foreignOrigin.json().error.message as string, /origine/i);

      const missingOrigin = await app.inject({
        method: 'POST',
        url: '/api/devices',
        headers: { 'content-type': 'application/json' },
        payload: {},
      });
      assert.notEqual(missingOrigin.statusCode, 403);

      await app.listen({ port: 0, host: '127.0.0.1' });
      const address = app.server.address();
      assert.ok(address && typeof address === 'object');

      const ownOrigin = await app.inject({
        method: 'POST',
        url: '/api/devices',
        headers: {
          host: '127.0.0.1',
          origin: `http://127.0.0.1:${address.port}`,
          'content-type': 'application/json',
        },
        payload: {},
      });
      assert.notEqual(ownOrigin.statusCode, 403);

      const viteOrigin = await app.inject({
        method: 'POST',
        url: '/api/devices',
        headers: {
          origin: 'http://localhost:5173',
          'content-type': 'application/json',
        },
        payload: {},
      });
      assert.notEqual(viteOrigin.statusCode, 403);
    } finally {
      await app.close();
      await unmountTestDatabase();
    }
  });
});
