/**
 * Tests — renommage des pièces jointes (stem éditable, extension figée).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createTestDb } from '../db/test-db.js';
import { devices, operators, sterilizers } from '../db/schema.js';
import { AppError } from '../errors.js';
import {
  addAttachments,
  getAttachmentById,
  normalizeAttachmentStem,
  renameAttachment,
  splitFilename,
} from './attachments.js';
import { createCycle } from './cycles.js';

/** PNG minimal valide pour les tests d'upload. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);

/** Prépare un cycle conforme avec stérilisateur / opérateur / dispositif. */
async function seedCycle() {
  const { db, userId } = await createTestDb();
  const [s] = await db
    .insert(sterilizers)
    .values({ userId, name: 'A', shortCode: 'S01', currentCycleNumber: 0 })
    .returning();
  const [o] = await db.insert(operators).values({ userId, name: 'Op' }).returning();
  const [d] = await db
    .insert(devices)
    .values({ userId, name: 'Turbine', category: 'R', dluDays: 90 })
    .returning();
  const cycle = await createCycle(db, userId, {
    cycleDate: '2026-08-05',
    cycleNumber: 1,
    sterilizerId: s!.id,
    operatorId: o!.id,
    checklistValidated: true,
    items: [{ deviceId: d!.id, quantity: 1 }],
  });
  return { db, userId, cycle };
}

describe('splitFilename / normalizeAttachmentStem', () => {
  it('sépare stem et extension', async () => {
    assert.deepEqual(splitFilename('photo-helix.png'), {
      stem: 'photo-helix',
      extension: '.png',
    });
    assert.deepEqual(splitFilename('archive.tar.gz'), {
      stem: 'archive.tar',
      extension: '.gz',
    });
    assert.deepEqual(splitFilename('sans-ext'), {
      stem: 'sans-ext',
      extension: '',
    });
  });

  it("retire l'extension figée retapée par erreur", async () => {
    assert.equal(normalizeAttachmentStem('photo.png', '.png'), 'photo');
    assert.equal(normalizeAttachmentStem('Photo.PNG', '.png'), 'Photo');
  });

  it('refuse un stem vide ou avec séparateurs', () => {
    assert.throws(
      () => normalizeAttachmentStem('   ', '.png'),
      (err: unknown) =>
        err instanceof AppError && /ne peut pas être vide/i.test(err.message),
    );
    assert.throws(
      () => normalizeAttachmentStem('a/b', '.png'),
      (err: unknown) =>
        err instanceof AppError && /non autorisés/i.test(err.message),
    );
    assert.throws(
      () => normalizeAttachmentStem('.png', '.png'),
      (err: unknown) =>
        err instanceof AppError && /ne peut pas être vide/i.test(err.message),
    );
  });
});

describe('renameAttachment', () => {
  it('renomme le stem sans toucher au stored_path', async () => {
    const { db, userId, cycle } = await seedCycle();
    const [created] = await addAttachments(db, userId, cycle.id, [
      {
        originalFilename: 'photo-helix.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    const before = await getAttachmentById(db, userId, created!.id);

    const renamed = await renameAttachment(db, userId, created!.id, 'test-bowie');
    assert.equal(renamed.originalFilename, 'test-bowie.png');

    const after = await getAttachmentById(db, userId, created!.id);
    assert.equal(after.originalFilename, 'test-bowie.png');
    assert.equal(after.storedPath, before.storedPath);
    assert.match(
      after.storedPath,
      /^users\/\d+\/cycles\/\d+\/attachments\/\d+\/[^/]+$/,
    );
  });

  it('refuse un homonyme dans le même cycle (insensible à la casse)', async () => {
    const { db, userId, cycle } = await seedCycle();
    const [kept, toRename] = await addAttachments(db, userId, cycle.id, [
      {
        originalFilename: 'photo-a.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
      {
        originalFilename: 'a-renommer.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);

    await assert.rejects(
      () => renameAttachment(db, userId, toRename!.id, 'PHOTO-A'),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 409);
        assert.match(err.message, /existe déjà/i);
        return true;
      },
    );

    assert.equal(
      (await getAttachmentById(db, userId, kept!.id)).originalFilename,
      'photo-a.png',
    );
    assert.equal(
      (await getAttachmentById(db, userId, toRename!.id)).originalFilename,
      'a-renommer.png',
    );
  });

  it('est idempotent si le nom ne change pas', async () => {
    const { db, userId, cycle } = await seedCycle();
    const [created] = await addAttachments(db, userId, cycle.id, [
      {
        originalFilename: 'stable.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    const again = await renameAttachment(db, userId, created!.id, 'stable');
    assert.equal(again.originalFilename, 'stable.png');
  });

  it('renvoie 404 si la pièce jointe est introuvable', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () => renameAttachment(db, userId, 99999, 'x'),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
  });
});
