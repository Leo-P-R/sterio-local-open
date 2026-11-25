/**
 * Tests de la validation de la racine disque des pièces jointes.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assertStorageRootDir } from './config.js';

describe('assertStorageRootDir', () => {
  it('accepte un chemin non vide', () => {
    assert.equal(assertStorageRootDir('/tmp/sterio-files'), '/tmp/sterio-files');
  });

  it('refuse une chaîne vide', () => {
    assert.throws(
      () => assertStorageRootDir(''),
      (error: unknown) => error instanceof Error && /obligatoire/.test(error.message),
    );
  });

  it('refuse une chaîne blanche', () => {
    assert.throws(
      () => assertStorageRootDir('   '),
      (error: unknown) => error instanceof Error && /obligatoire/.test(error.message),
    );
  });
});
