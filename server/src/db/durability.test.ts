/**
 * Arrêt brutal pendant des écritures confirmées.
 *
 * Un process enfant ouvre un pgdata temporaire avec la même fonction que
 * la production, insère en boucle, et publie le nombre de commits après
 * fsync. Le parent le tue par SIGKILL puis rouvre la base : au moins
 * toutes les lignes déjà publiées sont là.
 */

import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { openPersistentDatabase } from './index.js';
import { users } from './schema.js';
import { TEST_MIGRATIONS_DIR } from './test-db.js';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Quelques dizaines de lignes, assez pour que le kill tombe en pleine écriture. */
const CONFIRMED_BEFORE_KILL = 40;

function tsxCliPath(): string {
  const packageJsonPath = require.resolve('tsx/package.json');
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as {
    bin?: string | { tsx?: string };
  };
  const relative = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.tsx;
  if (!relative) {
    throw new Error('Binaire tsx introuvable.');
  }
  return path.resolve(path.dirname(packageJsonPath), relative);
}

function readCounter(counterPath: string): number | null {
  if (!fs.existsSync(counterPath)) {
    return null;
  }
  const text = fs.readFileSync(counterPath, 'utf8').trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }
  return Number(text);
}

describe('durabilité PGlite', () => {
  it('conserve les lignes confirmées après SIGKILL', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-durable-'));
    const counterPath = path.join(dataDir, 'confirmed.txt');
    const worker = path.join(__dirname, 'durability-worker.ts');
    let stderr = '';

    const child: ChildProcess = spawn(
      process.execPath,
      [tsxCliPath(), worker, dataDir, counterPath, TEST_MIGRATIONS_DIR, 'durability-test'],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });

    try {
      const deadline = Date.now() + 45_000;
      let observed = 0;
      while (observed < CONFIRMED_BEFORE_KILL) {
        if (child.exitCode !== null) {
          throw new Error(
            `Le process enfant s'est arrêté trop tôt (code ${child.exitCode}). ${stderr}`,
          );
        }
        if (Date.now() > deadline) {
          throw new Error(
            `Pas assez de lignes confirmées avant le délai (vu ${observed}). ${stderr}`,
          );
        }
        const current = readCounter(counterPath);
        if (current !== null) {
          observed = current;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }

      child.kill('SIGKILL');
      await once(child, 'exit');

      const confirmed = readCounter(counterPath);
      assert.ok(confirmed !== null && confirmed >= CONFIRMED_BEFORE_KILL);

      const reopened = await openPersistentDatabase({
        dataDir,
        migrationsDir: TEST_MIGRATIONS_DIR,
        appVersion: 'durability-test',
      });
      try {
        const rows = await reopened.db.select({ id: users.id }).from(users);
        assert.ok(
          rows.length >= confirmed,
          `lignes relues ${rows.length}, dernier compteur fsync ${confirmed}`,
        );
      } finally {
        await reopened.close();
      }
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        await once(child, 'exit').catch(() => undefined);
      }
      // Le SIGKILL peut laisser le dossier occupé une fraction de seconde.
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  });
});
