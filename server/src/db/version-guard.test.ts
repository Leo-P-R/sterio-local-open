/**
 * Refus d'ouverture si la version PGlite du dossier n'est pas celle embarquée.
 * Rien n'est écrit : ni pgdata, ni VERSION.json.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { startSterioServer } from '../start.js';
import { TEST_ASSETS_DIR, TEST_MIGRATIONS_DIR } from './test-db.js';

/** Empreinte des fichiers et noms de dossiers, pour détecter toute écriture. */
function snapshotTree(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full);
      if (entry.isDirectory()) {
        out.push(`dir:${relative}`);
        walk(full);
      } else {
        const hash = createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        out.push(`file:${relative}:${hash}`);
      }
    }
  };
  walk(dir);
  return out.sort();
}

describe('garde de version PGlite', () => {
  it('ne touche pas au dossier quand VERSION.json annonce une autre version', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-version-'));
    fs.writeFileSync(
      path.join(dataDir, 'VERSION.json'),
      JSON.stringify({ pglite: '9.9.9', app: '0.0.1' }, null, 2) + '\n',
    );
    fs.writeFileSync(path.join(dataDir, 'marqueur.txt'), 'intact');
    const before = snapshotTree(dataDir);

    const running = await startSterioServer({
      dataDir,
      clientDistDir: null,
      migrationsDir: TEST_MIGRATIONS_DIR,
      assetsDir: TEST_ASSETS_DIR,
      port: 0,
      appVersion: '0.1.0',
      extraAllowedOrigins: [],
    });

    try {
      assert.deepEqual(snapshotTree(dataDir), before);
      assert.equal(fs.existsSync(path.join(dataDir, 'pgdata')), false);

      const health = await fetch(`${running.url}/api/health`);
      assert.equal(health.status, 503);
      const body = (await health.json()) as { error: { code: string; message: string } };
      assert.equal(body.error.code, 'PGLITE_VERSION_MISMATCH');
      assert.match(body.error.message, /9\.9\.9/);
      assert.match(body.error.message, /ne l’ouvrira pas/);

      const page = await fetch(running.url);
      assert.equal(page.status, 200);
      const html = await page.text();
      assert.match(html, /ne peut pas ouvrir la base/i);
      assert.match(html, /9\.9\.9/);

      const devices = await fetch(`${running.url}/api/devices`);
      assert.equal(devices.status, 404);
    } finally {
      await running.close();
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  });

  it('refuse un pgdata sans VERSION.json et n’écrit rien', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-version-missing-'));
    fs.mkdirSync(path.join(dataDir, 'pgdata'));
    fs.writeFileSync(path.join(dataDir, 'pgdata', 'deja-la'), 'x');
    const before = snapshotTree(dataDir);

    const running = await startSterioServer({
      dataDir,
      clientDistDir: null,
      migrationsDir: TEST_MIGRATIONS_DIR,
      assetsDir: TEST_ASSETS_DIR,
      port: 0,
      appVersion: '0.1.0',
    });

    try {
      assert.deepEqual(snapshotTree(dataDir), before);
      const health = await fetch(`${running.url}/api/health`);
      const body = (await health.json()) as { error: { code: string; message: string } };
      assert.equal(health.status, 503);
      assert.equal(body.error.code, 'PGLITE_VERSION_MISMATCH');
      assert.match(body.error.message, /VERSION\.json est absent/);
    } finally {
      await running.close();
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  });
});
