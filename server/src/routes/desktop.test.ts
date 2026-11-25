/**
 * Routes du poste : à propos, ouverture limitée aux dossiers connus,
 * refus d’un hôte étranger. Le pont est une doublure, sans Electron.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { DesktopUpdateStatus, OpenDesktopFolderResult } from '@sterio/shared';

import { buildApp } from '../app.js';
import { createNeutralDesktopBridge, type DesktopBridge } from '../desktop/bridge.js';
import { mountTestDatabase, unmountTestDatabase } from '../db/index.js';
import { createTestDb } from '../db/test-db.js';

function bridgeWithMemory(): { bridge: DesktopBridge; opened: string[] } {
  const opened: string[] = [];
  const base = createNeutralDesktopBridge({
    appVersion: '0.1.0',
    platform: 'linux',
    dataDir: '/donnees/sterio-data',
    logsDir: '/donnees/sterio-data/logs',
  });
  const bridge: DesktopBridge = {
    ...base,
    openDirectory: async (directory: string): Promise<OpenDesktopFolderResult> => {
      opened.push(directory);
      return { ok: true };
    },
  };
  return { bridge, opened };
}

describe('routes du poste', () => {
  it('décrit le poste et n’ouvre que les dossiers connus', async () => {
    const { db, pglite } = await createTestDb();
    mountTestDatabase(db);
    const { bridge, opened } = bridgeWithMemory();
    const app = await buildApp({ desktop: bridge });

    try {
      const about = await app.inject({ method: 'GET', url: '/api/desktop/about' });
      assert.equal(about.statusCode, 200);
      const body = about.json();
      assert.equal(body.appVersion, '0.1.0');
      assert.equal(body.platform, 'linux');
      assert.equal(body.platformLabel, 'Linux');
      assert.equal(body.dataDir, '/donnees/sterio-data');
      assert.equal(body.logsDir, '/donnees/sterio-data/logs');
      assert.equal(body.license, 'AGPL-3.0-only');
      assert.equal(body.sourceUrl, 'https://github.com/Leo-P-R/sterio-local-open');

      const foreign = await app.inject({
        method: 'GET',
        url: '/api/desktop/about',
        headers: { host: 'evil.example' },
      });
      assert.equal(foreign.statusCode, 403);

      const data = await app.inject({
        method: 'POST',
        url: '/api/desktop/open',
        payload: { target: 'data' },
      });
      assert.equal(data.statusCode, 200);
      assert.equal(data.json().ok, true);

      const logs = await app.inject({
        method: 'POST',
        url: '/api/desktop/open',
        payload: { target: 'logs' },
      });
      assert.equal(logs.statusCode, 200);
      assert.deepEqual(opened, ['/donnees/sterio-data', '/donnees/sterio-data/logs']);

      const rejected = await app.inject({
        method: 'POST',
        url: '/api/desktop/open',
        payload: { target: '/etc/passwd' },
      });
      assert.equal(rejected.statusCode, 400);
      assert.match(rejected.json().error.message as string, /pas reconnu/);
      assert.equal(opened.length, 2);

      const update = await app.inject({ method: 'GET', url: '/api/desktop/update' });
      assert.equal(update.statusCode, 200);
      assert.equal(update.json().supported, false);
      assert.equal(update.json().state, 'unsupported');
      assert.equal(update.json().availableVersion, null);

      const checked = await app.inject({ method: 'POST', url: '/api/desktop/update/check' });
      assert.equal(checked.statusCode, 200);
      assert.equal(checked.json().state, 'unsupported');
      assert.notEqual(checked.json().state, 'available');

      const foreignUpdate = await app.inject({
        method: 'GET',
        url: '/api/desktop/update',
        headers: { host: 'evil.example' },
      });
      assert.equal(foreignUpdate.statusCode, 403);
      const foreignCheck = await app.inject({
        method: 'POST',
        url: '/api/desktop/update/check',
        headers: { host: 'evil.example' },
      });
      assert.equal(foreignCheck.statusCode, 403);
    } finally {
      await app.close();
      await unmountTestDatabase();
      await pglite.close();
    }
  });

  it('renvoie la version proposée par le pont, sans la recalculer', async () => {
    const { db, pglite } = await createTestDb();
    mountTestDatabase(db);
    const status: DesktopUpdateStatus = {
      supported: true,
      availableVersion: '1.2.3',
      downloadPageUrl: 'https://sterio.cloud/telechargement',
      state: 'available',
    };
    const bridge: DesktopBridge = {
      ...createNeutralDesktopBridge({
        appVersion: '0.9.0',
        platform: 'darwin',
        dataDir: '/donnees/sterio-data',
        logsDir: '/donnees/sterio-data/logs',
      }),
      getUpdateStatus: () => status,
      checkForUpdate: async () => status,
    };
    const app = await buildApp({ desktop: bridge });

    try {
      const read = await app.inject({ method: 'GET', url: '/api/desktop/update' });
      assert.equal(read.statusCode, 200);
      assert.deepEqual(read.json(), status);

      const forced = await app.inject({ method: 'POST', url: '/api/desktop/update/check' });
      assert.equal(forced.statusCode, 200);
      assert.deepEqual(forced.json(), status);

      const foreign = await app.inject({
        method: 'POST',
        url: '/api/desktop/update/check',
        headers: { host: 'evil.example' },
      });
      assert.equal(foreign.statusCode, 403);
    } finally {
      await app.close();
      await unmountTestDatabase();
      await pglite.close();
    }
  });
});
