/**
 * Tests HTTP — GET /api/attachments/:id/file (stream, nosniff).
 *
 * Le hook sert le cabinet local, le premier id créé par createTestDb.
 * Pas de cookie : une pièce jointe de ce cabinet est lisible, un id inconnu ne l'est pas.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildApp } from '../app.js';
import { devices, operators, sterilizers } from '../db/schema.js';
import { mountTestDatabase, unmountTestDatabase } from '../db/index.js';
import { createTestDb } from '../db/test-db.js';
import { addAttachments } from '../services/attachments.js';
import { createCycle } from '../services/cycles.js';

/** PNG minimal valide (magic bytes). */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);

describe('GET /api/attachments/:id/file', () => {
  it('sert le PNG du cabinet local, et 404 si l’id est inconnu', async () => {
    const { db, userId } = await createTestDb();

    const [sterilizer] = await db
      .insert(sterilizers)
      .values({ userId, name: 'A', shortCode: 'S01', currentCycleNumber: 0 })
      .returning();
    const [operator] = await db
      .insert(operators)
      .values({ userId, name: 'Op' })
      .returning();
    const [device] = await db
      .insert(devices)
      .values({ userId, name: 'Turbine', category: 'R', dluDays: 90 })
      .returning();
    const cycle = await createCycle(db, userId, {
      cycleDate: '2026-08-05',
      cycleNumber: 1,
      sterilizerId: sterilizer!.id,
      operatorId: operator!.id,
      checklistValidated: true,
      items: [{ deviceId: device!.id, quantity: 1 }],
    });

    const [attachment] = await addAttachments(db, userId, cycle.id, [
      {
        originalFilename: 'photo-helix.png',
        mimeType: 'image/png',
        buffer: PNG_BYTES,
      },
    ]);
    assert.ok(attachment);

    mountTestDatabase(db);
    const app = await buildApp();
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/attachments/${attachment.id}/file`,
      });
      assert.equal(response.statusCode, 200);
      assert.match(String(response.headers['content-type']), /^image\/png\b/);
      assert.equal(response.headers['x-content-type-options'], 'nosniff');
      assert.match(String(response.headers['content-disposition']), /inline/i);
      assert.equal(response.headers['content-length'], String(PNG_BYTES.byteLength));
      assert.deepEqual(response.rawPayload, PNG_BYTES);

      const missing = await app.inject({
        method: 'GET',
        url: '/api/attachments/999999/file',
      });
      assert.equal(missing.statusCode, 404);
    } finally {
      await app.close();
      await unmountTestDatabase();
    }
  });
});
