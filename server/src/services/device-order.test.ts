/**
 * Tests unitaires — helpers d’ordre personnalisé des dispositifs (`@sterio/shared`).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyDeviceOrder,
  mergeDeviceOrderAfterReorder,
} from '@sterio/shared';

describe('applyDeviceOrder', () => {
  const devices = [
    { id: 1, name: 'Alpha', archived: false },
    { id: 2, name: 'Bravo', archived: false },
    { id: 3, name: 'Charlie', archived: true },
    { id: 4, name: 'Delta', archived: false },
  ];

  it('fallback A→Z actifs puis archivés si order vide', async () => {
    const ordered = applyDeviceOrder(devices, []);
    assert.deepEqual(
      ordered.map((d) => d.id),
      [1, 2, 4, 3],
    );
  });

  it('ordonne les actifs selon la préférence et place les archivés en fin', async () => {
    const ordered = applyDeviceOrder(devices, [4, 1, 2, 3]);
    assert.deepEqual(
      ordered.map((d) => d.id),
      [4, 1, 2, 3],
    );
  });

  it('place les nouveaux ids (absents de la préférence) en fin des actifs', async () => {
    const ordered = applyDeviceOrder(devices, [2, 1]);
    assert.deepEqual(
      ordered.map((d) => d.id),
      [2, 1, 4, 3],
    );
  });

  it('ignore les ids orphelins de la préférence', async () => {
    const ordered = applyDeviceOrder(devices, [99, 4, 1]);
    assert.deepEqual(
      ordered.map((d) => d.id),
      [4, 1, 2, 3],
    );
  });
});

describe('mergeDeviceOrderAfterReorder', () => {
  it('conserve les ids non actifs en queue après un reorder', async () => {
    const merged = mergeDeviceOrderAfterReorder([1, 3, 2, 9], [2, 1]);
    assert.deepEqual(merged, [2, 1, 3, 9]);
  });
});
