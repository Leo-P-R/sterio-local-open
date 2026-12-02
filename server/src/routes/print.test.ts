/**
 * Impression depuis le poste : le PDF est écrit puis ouvert.
 * Le pont est une doublure, sans Electron. Le dossier de données est réel.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { FastifyInstance } from 'fastify';

import { buildApp } from '../app.js';
import { createNeutralDesktopBridge, type DesktopBridge, type OpenPrintedFileResult } from '../desktop/bridge.js';
import { mountTestDatabase, unmountTestDatabase, type SterioDb } from '../db/index.js';
import { devices, operators, sterilizers } from '../db/schema.js';
import { createTestDb } from '../db/test-db.js';
import { createCycle } from '../services/cycles.js';
import { acquireRestoreLock, releaseRestoreLock } from '../services/restore-lock.js';

function makeDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-print-route-'));
}

function printingBridge(
  dataDir: string,
  openResult?: OpenPrintedFileResult,
): { bridge: DesktopBridge; opened: string[] } {
  const opened: string[] = [];
  const base = createNeutralDesktopBridge({
    appVersion: '1.0.0',
    platform: 'linux',
    dataDir,
    logsDir: path.join(dataDir, 'logs'),
  });
  const bridge: DesktopBridge = {
    ...base,
    canOpenPrintedFiles: () => true,
    openPrintedFile: async (absolutePath: string) => {
      opened.push(absolutePath);
      return openResult ?? { ok: true };
    },
  };
  return { bridge, opened };
}

/** Catalogue minimal, le même que pour les PDF d’étiquettes. */
async function seed(db: SterioDb, userId: number) {
  const [sterilizer] = await db.insert(sterilizers).values({
    userId,
    name: 'Autoclave Principal',
    shortCode: 'S01',
    currentCycleNumber: 0,
  }).returning();
  const [operator] = await db
    .insert(operators)
    .values({ userId, name: 'Marie Dupont' })
    .returning();
  const [device] = await db.insert(devices).values({
    userId,
    name: 'Turbine',
    category: 'Rotatif',
    dluDays: 90,
  }).returning();
  if (!sterilizer || !operator || !device) {
    throw new Error('Le catalogue de test n’a pas été créé.');
  }
  return { sterilizer, operator, device };
}

async function withApp(
  dataDir: string,
  bridge: DesktopBridge,
  run: (ctx: { app: FastifyInstance; db: SterioDb; userId: number }) => Promise<void>,
): Promise<void> {
  const { db, pglite, userId } = await createTestDb();
  mountTestDatabase(db);
  const app = await buildApp({ desktop: bridge });
  try {
    await run({ app, db, userId });
  } finally {
    releaseRestoreLock(userId);
    await app.close();
    await unmountTestDatabase();
    await pglite.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

function printNames(dataDir: string): string[] {
  const directory = path.join(dataDir, 'impressions');
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory);
}

describe('impression', () => {
  it('écrit les étiquettes d’un cycle conforme et les fait ouvrir', async () => {
    const dataDir = makeDataDir();
    const { bridge, opened } = printingBridge(dataDir);
    await withApp(dataDir, bridge, async ({ app, db, userId }) => {
      const { sterilizer, operator, device } = await seed(db, userId);
      const cycle = await createCycle(db, userId, {
        cycleDate: '2026-07-29',
        cycleNumber: 4,
        sterilizerId: sterilizer.id,
        operatorId: operator.id,
        checklistValidated: true,
        items: [{ deviceId: device.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: '/api/desktop/print',
        payload: { document: 'labels', id: cycle.id },
      });

      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { opened: true });
      assert.equal(opened.length, 1);
      const written = opened[0];
      assert.ok(written);
      assert.equal(path.dirname(written), path.resolve(dataDir, 'impressions'));
      assert.equal(path.basename(written), 'etiquettes-cycle-4.pdf');
      assert.equal(fs.readFileSync(written).subarray(0, 4).toString('utf8'), '%PDF');
    });
  });

  it('refuse les étiquettes d’un cycle non conforme sans rien écrire', async () => {
    const dataDir = makeDataDir();
    const { bridge, opened } = printingBridge(dataDir);
    await withApp(dataDir, bridge, async ({ app, db, userId }) => {
      const { sterilizer, operator, device } = await seed(db, userId);
      const cycle = await createCycle(db, userId, {
        cycleDate: '2026-07-29',
        cycleNumber: 1,
        sterilizerId: sterilizer.id,
        operatorId: operator.id,
        checklistValidated: false,
        nonconformityReason: 'Indicateur chimique non conforme',
        items: [{ deviceId: device.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: '/api/desktop/print',
        payload: { document: 'labels', id: cycle.id },
      });

      assert.equal(response.statusCode, 400);
      assert.match(response.json().error.message as string, /non conforme/);
      assert.deepEqual(printNames(dataDir), []);
      assert.deepEqual(opened, []);
    });
  });

  it('répond en français quand le cycle est inconnu', async () => {
    const dataDir = makeDataDir();
    const { bridge } = printingBridge(dataDir);
    await withApp(dataDir, bridge, async ({ app }) => {
      for (const document of ['labels', 'report'] as const) {
        const response = await app.inject({
          method: 'POST',
          url: '/api/desktop/print',
          payload: { document, id: 999_999 },
        });
        assert.equal(response.statusCode, 404);
        assert.match(response.json().error.message as string, /introuvable/);
      }
      assert.deepEqual(printNames(dataDir), []);
    });
  });

  it('refuse un corps invalide avec un message en français', async () => {
    const dataDir = makeDataDir();
    const { bridge } = printingBridge(dataDir);
    await withApp(dataDir, bridge, async ({ app }) => {
      const cases: Array<{ payload: unknown; message: RegExp }> = [
        { payload: { document: 'csv', id: 1 }, message: /n’est pas reconnu/ },
        { payload: { document: 'labels', id: 0 }, message: /entier supérieur à zéro/ },
        { payload: { document: 'labels', id: 1.5 }, message: /entier supérieur à zéro/ },
        { payload: { document: 'labels' }, message: /entier supérieur à zéro/ },
        { payload: { document: 'labels', id: '1' }, message: /entier supérieur à zéro/ },
        { payload: {}, message: /n’est pas reconnu/ },
      ];
      for (const entry of cases) {
        const response = await app.inject({
          method: 'POST',
          url: '/api/desktop/print',
          payload: entry.payload as never,
        });
        assert.equal(response.statusCode, 400);
        assert.equal(response.json().error.code, 'VALIDATION_ERROR');
        assert.match(response.json().error.message as string, entry.message);
      }
      assert.deepEqual(printNames(dataDir), []);
    });
  });

  it('ne génère rien quand le poste ne peut pas ouvrir un fichier', async () => {
    const dataDir = makeDataDir();
    const bridge = createNeutralDesktopBridge({
      appVersion: '1.0.0',
      platform: 'linux',
      dataDir,
      logsDir: path.join(dataDir, 'logs'),
    });
    await withApp(dataDir, bridge, async ({ app }) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/desktop/print',
        payload: { document: 'labels', id: 1 },
      });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { opened: false });
      assert.equal(fs.existsSync(path.join(dataDir, 'impressions')), false);
    });
  });

  it('signale une impression impossible quand le lecteur refuse le fichier', async () => {
    const dataDir = makeDataDir();
    const { bridge, opened } = printingBridge(dataDir, { ok: false, message: 'lecteur absent' });
    await withApp(dataDir, bridge, async ({ app, db, userId }) => {
      const { sterilizer, operator, device } = await seed(db, userId);
      const cycle = await createCycle(db, userId, {
        cycleDate: '2026-07-29',
        cycleNumber: 2,
        sterilizerId: sterilizer.id,
        operatorId: operator.id,
        checklistValidated: true,
        items: [{ deviceId: device.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: '/api/desktop/print',
        payload: { document: 'labels', id: cycle.id },
      });

      assert.equal(response.statusCode, 500);
      assert.equal(response.json().error.message, 'Impression impossible.');
      assert.equal(opened.length, 1);
      const written = opened[0];
      assert.ok(written);
      assert.equal(fs.readFileSync(written).subarray(0, 4).toString('utf8'), '%PDF');
    });
  });

  it('n’écrit pas pendant une restauration', async () => {
    const dataDir = makeDataDir();
    const { bridge } = printingBridge(dataDir);
    await withApp(dataDir, bridge, async ({ app, userId }) => {
      acquireRestoreLock(userId);
      const response = await app.inject({
        method: 'POST',
        url: '/api/desktop/print',
        payload: { document: 'labels', id: 1 },
      });
      assert.equal(response.statusCode, 503);
      assert.match(response.json().error.message as string, /restauration/);
      assert.deepEqual(printNames(dataDir), []);
    });
  });
});
