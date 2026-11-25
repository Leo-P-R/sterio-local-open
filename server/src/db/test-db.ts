/**
 * Base PGlite en mémoire pour les tests unitaires du serveur.
 *
 * Chaque appel isole une instance fraîche, applique les mêmes migrations
 * que la production et crée le cabinet local (plus petit id). Les tests de
 * persistance et de durabilité n'utilisent pas ce helper : ils ouvrent un
 * dossier via `openPersistentDatabase`, comme le démarrage.
 *
 * Le dossier des polices et la racine des pièces jointes sont préparés ici.
 * Ce calcul de chemin est autorisé : c'est un helper de test, pas le serveur.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import { configurePdfAssets } from '../pdf/assets.js';
import { configureLocalStorage, getStorage } from '../storage/index.js';
import * as schema from './schema.js';
import type { SterioDb } from './index.js';
import { ensureLocalUser, seedUser } from './users.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Racine du package server (`src/db` → `../..`). */
const SERVER_ROOT = path.resolve(__dirname, '../..');

/** Migrations réellement embarquées (même dossier qu'en production). */
export const TEST_MIGRATIONS_DIR = path.join(SERVER_ROOT, 'src/db/migrations');

/** Polices et marque PDF (`server/assets`). */
export const TEST_ASSETS_DIR = path.join(SERVER_ROOT, 'assets');

/** Racine disque partagée des pièces jointes de la suite de tests. */
let sharedFilesDir: string | null = null;

/**
 * Prépare polices et stockage disque pour les tests qui génèrent un PDF
 * ou une pièce jointe. Idempotent. Si un test a réinitialisé le stockage,
 * le reconfigure sur le même dossier temporaire.
 */
export function prepareTestRuntime(): void {
  configurePdfAssets(TEST_ASSETS_DIR);
  try {
    getStorage();
  } catch {
    if (!sharedFilesDir) {
      sharedFilesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-test-files-'));
    }
    configureLocalStorage(sharedFilesDir);
  }
}

/** Résultat d'une base de test en mémoire. */
export interface TestDbHandle {
  db: SterioDb;
  /** Instance PGlite sous-jacente (fermeture explicite si le test en a besoin). */
  pglite: PGlite;
  /** Id du cabinet local (plus petit id). */
  userId: number;
}

/**
 * Ouvre une base PGlite mémoire, migrée, avec le cabinet local.
 * Un appel = une base vierge.
 */
export async function createTestDb(): Promise<TestDbHandle> {
  prepareTestRuntime();
  const pglite = new PGlite();
  const db = drizzle(pglite, { schema });
  await migrate(db, { migrationsFolder: TEST_MIGRATIONS_DIR });
  const userId = await ensureLocalUser(db);
  return { db, pglite, userId };
}

/** Réexport pour les tests d'isolation. */
export { seedUser };
