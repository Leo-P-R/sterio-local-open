/**
 * Empreinte d’intégrité des binaires PJ (`attachments.content_sha256` au T2).
 * Hex minuscule 64 caractères — jamais de Base64.
 */

import { createHash } from 'node:crypto';

/** SHA-256 du buffer, hex lowercase. */
export function sha256Hex(body: Buffer | Uint8Array): string {
  return createHash('sha256').update(body).digest('hex');
}
