/**
 * Garde R1 : le paquet serveur n’importe jamais Electron.
 * Un import, un require ou un import dynamique ferait entrer la coquille
 * dans le métier et empêcherait `npm run dev` sans Electron.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

const ELECTRON_IMPORT =
  /from\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)|import\(\s*['"]electron['"]\s*\)/;

function typescriptFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...typescriptFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      found.push(full);
    }
  }
  return found;
}

describe('indépendance du serveur', () => {
  it('n’importe pas electron', () => {
    const offenders: string[] = [];
    for (const file of typescriptFiles(SRC_ROOT)) {
      const source = fs.readFileSync(file, 'utf8');
      if (ELECTRON_IMPORT.test(source)) {
        offenders.push(path.relative(SRC_ROOT, file));
      }
    }
    assert.deepEqual(offenders, []);
  });
});
