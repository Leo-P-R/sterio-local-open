/**
 * Tests SHA-256 hex lowercase (intégrité PJ).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sha256Hex } from './checksum.js';

describe('sha256Hex', () => {
  it('produit le SHA-256 connu du buffer vide', () => {
    assert.equal(
      sha256Hex(Buffer.from('')),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('retourne 64 caractères hex minuscules', () => {
    const digest = sha256Hex(Buffer.from('sterio'));
    assert.equal(digest.length, 64);
    assert.match(digest, /^[0-9a-f]{64}$/);
    assert.equal(digest, digest.toLowerCase());
  });

  it('accepte un Uint8Array', () => {
    assert.equal(sha256Hex(new Uint8Array()), sha256Hex(Buffer.from('')));
  });
});
