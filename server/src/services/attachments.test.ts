/**
 * Tests — validation des signatures binaires + cycle de vie storage (T2).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eq } from 'drizzle-orm';

import { createTestDb, seedUser } from '../db/test-db.js';
import { attachments, devices, operators, sterilizers } from '../db/schema.js';
import { AppError } from '../errors.js';
import { getStorage, sha256Hex, StorageNotFoundError } from '../storage/index.js';
import {
  addAttachments,
  assertAttachmentContent,
  deleteAttachment,
  detectMimeFromMagicBytes,
  getAttachmentById,
} from './attachments.js';
import { createCycle } from './cycles.js';

/** En-tête PNG minimal valide. */
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
/** En-tête JPEG minimal. */
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
/** En-tête PDF minimal. */
const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
/** Contenu script déguisé. */
const FAKE_SCRIPT = Buffer.from('#!/bin/sh\necho pwned\n');

/** PNG un peu plus long pour le cycle de vie (magic bytes valides). */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);

const OBJECT_KEY_RE =
  /^users\/\d+\/cycles\/\d+\/attachments\/\d+\/[^/]+$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

/** Prépare un cycle conforme pour un cabinet donné. */
async function seedCycle(
  db: Awaited<ReturnType<typeof createTestDb>>['db'],
  userId: number,
) {
  const [s] = await db
    .insert(sterilizers)
    .values({ userId, name: 'A', shortCode: 'S01', currentCycleNumber: 0 })
    .returning();
  const [o] = await db.insert(operators).values({ userId, name: 'Op' }).returning();
  const [d] = await db
    .insert(devices)
    .values({ userId, name: 'Turbine', category: 'R', dluDays: 90 })
    .returning();
  return createCycle(db, userId, {
    cycleDate: '2026-08-05',
    cycleNumber: 1,
    sterilizerId: s!.id,
    operatorId: o!.id,
    checklistValidated: true,
    items: [{ deviceId: d!.id, quantity: 1 }],
  });
}

describe('detectMimeFromMagicBytes', () => {
  it('reconnaît JPEG, PNG et PDF', () => {
    assert.equal(detectMimeFromMagicBytes(JPEG_MAGIC), 'image/jpeg');
    assert.equal(detectMimeFromMagicBytes(PNG_MAGIC), 'image/png');
    assert.equal(detectMimeFromMagicBytes(PDF_MAGIC), 'application/pdf');
  });

  it('refuse un contenu sans signature connue', async () => {
    assert.equal(detectMimeFromMagicBytes(FAKE_SCRIPT), null);
  });
});

describe('assertAttachmentContent', () => {
  it('accepte un PNG déclaré et réel', async () => {
    assert.equal(assertAttachmentContent(PNG_MAGIC, 'image/png'), 'image/png');
  });

  it('refuse un script déclaré comme image/png', async () => {
    assert.throws(
      () => assertAttachmentContent(FAKE_SCRIPT, 'image/png'),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /contenu/i);
        return true;
      },
    );
  });

  it('refuse un décalage MIME déclaré / contenu réel', async () => {
    assert.throws(
      () => assertAttachmentContent(PNG_MAGIC, 'image/jpeg'),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.match(err.message, /ne correspond pas/i);
        return true;
      },
    );
  });
});

describe('cycle de vie PJ (storage local)', () => {
  it('upload → clé ADR 012 + sha256 + relecture → delete objet absent', async () => {
    const { db, userId } = await createTestDb();
    const cycle = await seedCycle(db, userId);

    const [created] = await addAttachments(db, userId, cycle.id, [
      {
        originalFilename: 'photo-helix.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    assert.ok(created);

    const [row] = await db
      .select()
      .from(attachments)
      .where(eq(attachments.id, created.id));
    assert.ok(row);
    assert.match(row.storedPath, OBJECT_KEY_RE);
    assert.match(row.contentSha256, SHA256_HEX_RE);
    assert.equal(row.contentSha256, sha256Hex(PNG_BYTES));

    const stored = await getAttachmentById(db, userId, created.id);
    assert.equal(stored.storedPath, row.storedPath);
    assert.ok(!stored.storedPath.startsWith('pending:'));

    const reread = await getStorage().getBuffer(row.storedPath);
    assert.deepEqual(reread, PNG_BYTES);

    await deleteAttachment(db, userId, created.id);

    await assert.rejects(
      () => getStorage().getBuffer(row.storedPath),
      (err: unknown) => err instanceof StorageNotFoundError,
    );
    await assert.rejects(
      () => getAttachmentById(db, userId, created.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
  });

  it('isole A : getAttachmentById refuse l’id d’une PJ du cabinet B', async () => {
    const { db } = await createTestDb();
    const userA = await seedUser(db);
    const userB = await seedUser(db);
    const cycleA = await seedCycle(db, userA);
    const cycleB = await seedCycle(db, userB);

    const [attA] = await addAttachments(db, userA, cycleA.id, [
      {
        originalFilename: 'cabinet-a.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    const [attB] = await addAttachments(db, userB, cycleB.id, [
      {
        originalFilename: 'cabinet-b.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    assert.ok(attA && attB);

    const storedB = await getAttachmentById(db, userB, attB.id);
    assert.match(storedB.storedPath, /^users\/\d+\/cycles\/\d+\//);
    assert.ok(
      storedB.storedPath.startsWith(`users/${userB}/`),
      'la clé objet de B reste sous son préfixe cabinet',
    );

    await assert.rejects(
      () => getAttachmentById(db, userA, attB.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
    await assert.rejects(
      () => getAttachmentById(db, userB, attA.id),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );

    const storedA = await getAttachmentById(db, userA, attA.id);
    const bodyA = await getStorage().getBuffer(storedA.storedPath);
    assert.deepEqual(bodyA, PNG_BYTES);
  });
});
