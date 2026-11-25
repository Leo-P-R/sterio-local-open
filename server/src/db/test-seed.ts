/**
 * Données de seed communes pour les tests serveur (PGlite).
 */

import type { SterioDb } from './index.js';
import { devices, operators, sterilizers } from './schema.js';

/** Insère un catalogue minimal pour les scénarios de cycle. */
export async function seedCatalog(db: SterioDb, userId: number) {
  const [sterilizer] = await db
    .insert(sterilizers)
    .values({ userId, name: 'Autoclave 1', shortCode: 'S01', currentCycleNumber: 157 })
    .returning();

  const [operator] = await db
    .insert(operators)
    .values({ userId, name: 'Dr Martin' })
    .returning();

  const [turbine] = await db
    .insert(devices)
    .values({ userId, name: 'Turbine', category: 'Rotatif', dluDays: 90 })
    .returning();

  const [forceps] = await db
    .insert(devices)
    .values({ userId, name: 'Pince', category: 'Instrument', dluDays: 30 })
    .returning();

  return { sterilizer: sterilizer!, operator: operator!, turbine: turbine!, forceps: forceps! };
}

/** Catalogue M5 avec deux stérilisateurs et deux opérateurs. */
export async function seedCatalogM5(db: SterioDb, userId: number) {
  const [sterilizer] = await db
    .insert(sterilizers)
    .values({ userId, name: 'Autoclave 1', shortCode: 'S01', currentCycleNumber: 10 })
    .returning();
  const [sterilizer2] = await db
    .insert(sterilizers)
    .values({ userId, name: 'Autoclave 2', shortCode: 'S02', currentCycleNumber: 5 })
    .returning();
  const [operator] = await db
    .insert(operators)
    .values({ userId, name: 'Dr Martin' })
    .returning();
  const [operator2] = await db
    .insert(operators)
    .values({ userId, name: 'Assistante Léa' })
    .returning();
  const [turbine] = await db
    .insert(devices)
    .values({ userId, name: 'Turbine', category: 'Rotatif', dluDays: 90 })
    .returning();
  const [forceps] = await db
    .insert(devices)
    .values({ userId, name: 'Pince', category: 'Instrument', dluDays: 30 })
    .returning();

  return {
    sterilizer: sterilizer!,
    sterilizer2: sterilizer2!,
    operator: operator!,
    operator2: operator2!,
    turbine: turbine!,
    forceps: forceps!,
  };
}
