/**
 * Vérification ponctuelle : le rapport PDF liste les noms de pièces jointes.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { createTestDb } from '../db/test-db.js';
import { devices, operators, sterilizers } from '../db/schema.js';
import { addAttachments } from '../services/attachments.js';
import { createCycle } from '../services/cycles.js';
import { generateReportPdf } from './report.js';

describe('PDF rapport — pièces jointes M5', () => {
  it('mentionne les noms de fichiers des pièces jointes', async () => {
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

    const c = await createCycle(db, userId, {
      cycleDate: '2026-07-29',
      cycleNumber: 1,
      sterilizerId: s.id,
      operatorId: o.id,
      checklistValidated: true,
      items: [{ deviceId: d.id, quantity: 1 }],
    });

    await addAttachments(db, userId, c.id, [
      {
        originalFilename: 'photo-helix.png',
        mimeType: 'image/png',
        buffer: Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
        ]),
      },
    ]);

    const { bytes } = await generateReportPdf(db, userId, c.id);
    const doc = await getDocument({ data: bytes, useSystemFonts: true }).promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text +=
        content.items.map((it) => ('str' in it ? String(it.str) : '')).join(' ') +
        '\n';
    }

    assert.match(text, /photo-helix\.png/);
  });
});
