/**
 * Seed traçabilité : catalogue + cycle conforme avec exemplaires.
 */

import type { SterioDb } from './index.js';
import { devices, operators, sterilizers } from './schema.js';
import { createCycle } from '../services/cycles.js';

export async function seedWithConformingCycle(db: SterioDb, userId: number) {
  const [sterilizer] = await db
    .insert(sterilizers)
    .values({ userId, name: 'Autoclave 1', shortCode: 'S01', currentCycleNumber: 0 })
    .returning();
  const [operator] = await db
    .insert(operators)
    .values({ userId, name: 'Alice' })
    .returning();
  const [turbine] = await db
    .insert(devices)
    .values({ userId, name: 'Turbine', category: 'Rotatif', dluDays: 90 })
    .returning();
  const [pince] = await db
    .insert(devices)
    .values({ userId, name: 'Pince', category: 'Instrument', dluDays: 30 })
    .returning();

  const cycle = await createCycle(db, userId, {
    cycleDate: '2026-08-02',
    cycleNumber: 1,
    sterilizerId: sterilizer!.id,
    operatorId: operator!.id,
    checklistValidated: true,
    items: [
      { deviceId: turbine!.id, quantity: 2 },
      { deviceId: pince!.id, quantity: 1 },
    ],
  });

  const uniqueIds = cycle.items.flatMap((item) =>
    item.instances.map((i) => i.uniqueId),
  );

  return {
    sterilizer: sterilizer!,
    operator: operator!,
    turbine: turbine!,
    pince: pince!,
    cycle,
    uniqueIds,
  };
}
