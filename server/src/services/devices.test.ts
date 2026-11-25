/**
 * Tests unitaires — catalogue des dispositifs (catégorie facultative).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createTestDb } from '../db/test-db.js';
import { createDevice, updateDevice } from './devices.js';

describe('devices — catégorie facultative', () => {
  it('crée un dispositif sans catégorie (chaîne vide)', async () => {
    const { db, userId } = await createTestDb();
    const device = await createDevice(db, userId, {
      name: 'Turbine',
      dluDays: 90,
    });

    assert.equal(device.name, 'Turbine');
    assert.equal(device.category, '');
    assert.equal(device.dluDays, 90);
  });

  it('accepte une catégorie vide explicite et normalise les espaces', async () => {
    const { db, userId } = await createTestDb();
    const device = await createDevice(db, userId, {
      name: 'Pince',
      category: '   ',
      dluDays: 30,
    });

    assert.equal(device.category, '');
  });

  it('conserve une catégorie renseignée et permet de la vider à la mise à jour', async () => {
    const { db, userId } = await createTestDb();
    const created = await createDevice(db, userId, {
      name: 'Cassette',
      category: ' Instrument ',
      dluDays: 60,
    });

    assert.equal(created.category, 'Instrument');

    const updated = await updateDevice(db, userId, created.id, {
      name: 'Cassette',
      category: '',
      dluDays: 60,
    });

    assert.equal(updated.category, '');
  });
});
