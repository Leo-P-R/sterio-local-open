/**
 * Tests des clés objet ADR 012 et de l’isolation des préfixes user.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  assertSafeObjectKey,
  buildAttachmentObjectKey,
  cyclePrefix,
  userPrefix,
} from './keys.js';

describe('buildAttachmentObjectKey', () => {
  it('suit le format ADR 012', () => {
    assert.equal(
      buildAttachmentObjectKey({
        userId: 1,
        cycleId: 12,
        attachmentId: 34,
        safeFilename: 'photo.png',
      }),
      'users/1/cycles/12/attachments/34/photo.png',
    );
  });

  it('refuse `..` dans le nom de fichier', () => {
    assert.throws(
      () =>
        buildAttachmentObjectKey({
          userId: 1,
          cycleId: 1,
          attachmentId: 1,
          safeFilename: 'foo..png',
        }),
      /invalide/,
    );
  });

  it('refuse `/` dans le nom de fichier', () => {
    assert.throws(
      () =>
        buildAttachmentObjectKey({
          userId: 1,
          cycleId: 1,
          attachmentId: 1,
          safeFilename: 'a/b.png',
        }),
      /invalide/,
    );
  });

  it('refuse les identifiants non entiers', () => {
    assert.throws(
      () =>
        buildAttachmentObjectKey({
          userId: 1.5,
          cycleId: 1,
          attachmentId: 1,
          safeFilename: 'a.png',
        }),
      /entier/,
    );
    assert.throws(
      () =>
        buildAttachmentObjectKey({
          userId: 0,
          cycleId: 1,
          attachmentId: 1,
          safeFilename: 'a.png',
        }),
      /entier/,
    );
    assert.throws(
      () =>
        buildAttachmentObjectKey({
          userId: 1,
          cycleId: -2,
          attachmentId: 1,
          safeFilename: 'a.png',
        }),
      /entier/,
    );
  });
});

describe('userPrefix / cyclePrefix', () => {
  it('userPrefix(1) === users/1/ et n’est pas préfixe de users/11/', () => {
    assert.equal(userPrefix(1), 'users/1/');
    assert.equal('users/11/foo'.startsWith(userPrefix(1)), false);
    assert.equal('users/1/cycles/9/x'.startsWith(userPrefix(1)), true);
    assert.equal('users/11/foo'.startsWith('users/1'), true);
  });

  it('cyclePrefix porte le slash final', () => {
    assert.equal(cyclePrefix(7, 99), 'users/7/cycles/99/');
  });
});

describe('assertSafeObjectKey', () => {
  it('refuse `..`, chemin absolu, `//` et clé vide', () => {
    assert.throws(() => assertSafeObjectKey('users/1/../x'), /traversée/);
    assert.throws(() => assertSafeObjectKey('/etc/passwd'), /absolu/);
    assert.throws(() => assertSafeObjectKey('users//1/x'), /segment vide/);
    assert.throws(() => assertSafeObjectKey(''), /vide/);
    assert.doesNotThrow(() => assertSafeObjectKey('app-health/canary'));
  });
});
