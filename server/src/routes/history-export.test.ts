/**
 * Tests — routes export documentaire de l'historique.
 *
 * Le hook pose le cabinet local (premier id créé par createTestDb).
 * Les requêtes n'envoient ni cookie ni jeton.
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.js';
import { mountTestDatabase, unmountTestDatabase } from '../db/index.js';
import { createTestDb } from '../db/test-db.js';
import { resetHistoryExportJobsForTests } from '../services/history-export-jobs.js';

describe('API history-export', () => {
  before(async () => {
    const { db } = await createTestDb();
    mountTestDatabase(db);
  });

  after(async () => {
    resetHistoryExportJobsForTests();
    await unmountTestDatabase();
  });

  it('enchaîne POST → poll → fichier ZIP (historique vide)', async () => {
    resetHistoryExportJobsForTests();
    const app = await buildApp();

    const start = await app.inject({
      method: 'POST',
      url: '/api/history-export',
    });

    assert.equal(start.statusCode, 202);
    const startJson = start.json() as { jobId: string };
    assert.ok(startJson.jobId);

    let done = false;
    let attempts = 0;
    while (!done && attempts < 50) {
      attempts += 1;
      const status = await app.inject({
        method: 'GET',
        url: `/api/history-export/${startJson.jobId}`,
      });
      const json = status.json() as {
        status: string;
        downloadUrl?: string;
      };
      if (json.status === 'ready') {
        done = true;
        const download = await app.inject({
          method: 'GET',
          url: `/api/history-export/${startJson.jobId}/file`,
        });
        assert.equal(download.statusCode, 200);
        assert.ok(download.headers['content-type']?.includes('application/zip'));
      } else if (json.status === 'failed') {
        throw new Error('Export job failed');
      } else {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    assert.ok(done, 'job did not complete in time');

    await app.close();
  });
});
