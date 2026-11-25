/**
 * Cabinet local : une ligne `users` et sa ligne `settings`.
 *
 * Pas de compte. Le premier démarrage insère la ligne avec les défauts SQL
 * si la table est vide. Les tests d'isolation ajoutent un second cabinet
 * pour vérifier que les services filtrent toujours par `user_id`.
 */

import {
  LABEL_DEFAULT_CODE_TYPE,
  LABEL_DEFAULT_HEIGHT_MM,
  LABEL_DEFAULT_WIDTH_MM,
} from '@sterio/shared';
import { asc, eq } from 'drizzle-orm';

import type { SterioDb } from './index.js';
import { settings, users } from './schema.js';

/**
 * Garantit le cabinet local.
 *
 * S'il n'y a aucune ligne `users`, en insère une (identity et horodatages
 * laissés aux défauts SQL). Garantit ensuite la ligne `settings` de ce
 * cabinet, avec les constantes partagées. Retourne toujours le plus petit id,
 * même si d'autres lignes ont été ajoutées pour les tests.
 */
export async function ensureLocalUser(db: SterioDb): Promise<number> {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .orderBy(asc(users.id))
    .limit(1);

  let userId = existing[0]?.id;
  if (userId === undefined) {
    const inserted = await db.insert(users).values({}).returning({ id: users.id });
    userId = inserted[0]?.id;
    if (userId === undefined) {
      throw new Error('Impossible de créer le cabinet local.');
    }
  }

  await ensureSettingsForUser(db, userId);
  return userId;
}

/**
 * Insère un cabinet supplémentaire et ses réglages.
 * Réservé aux tests d'isolation : le hook HTTP continue d'utiliser
 * le plus petit id, pas celui renvoyé ici.
 */
export async function seedUser(db: SterioDb): Promise<number> {
  const inserted = await db.insert(users).values({}).returning({ id: users.id });
  const userId = inserted[0]?.id;
  if (userId === undefined) {
    throw new Error('Impossible de créer le cabinet de test.');
  }
  await ensureSettingsForUser(db, userId);
  return userId;
}

/**
 * Insère les paramètres par défaut d'un cabinet s'ils n'existent pas.
 * Les dimensions et le type de code viennent des constantes partagées.
 */
export async function ensureSettingsForUser(db: SterioDb, userId: number): Promise<void> {
  const existing = await db
    .select({ id: settings.id })
    .from(settings)
    .where(eq(settings.userId, userId))
    .then((rows) => rows[0]);

  if (existing) {
    return;
  }

  await db.insert(settings).values({
    userId,
    labelWidthMm: LABEL_DEFAULT_WIDTH_MM,
    labelHeightMm: LABEL_DEFAULT_HEIGHT_MM,
    labelCodeType: LABEL_DEFAULT_CODE_TYPE,
  });
}
