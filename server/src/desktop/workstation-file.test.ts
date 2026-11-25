/**
 * Document partagé `config.json` : lecture tolérante et verrou d’écriture.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  readWorkstationDocument,
  updateWorkstationDocument,
  workstationConfigPath,
} from './workstation-file.js';

describe('document du poste', () => {
  it('ignore un fichier absent ou illisible et retire un verrou périmé', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-cfg-'));
    try {
      assert.deepEqual(readWorkstationDocument(dataDir), {});
      fs.writeFileSync(workstationConfigPath(dataDir), '{cassé', 'utf8');
      assert.deepEqual(readWorkstationDocument(dataDir), {});

      const lock = path.join(dataDir, 'config.json.lock');
      fs.writeFileSync(lock, 'ancien-processus', 'utf8');
      const stale = new Date(Date.now() - 20_000);
      fs.utimesSync(lock, stale, stale);

      fs.writeFileSync(
        workstationConfigPath(dataDir),
        `${JSON.stringify({ backup: { enabled: false }, window: { x: 1 } })}\n`,
        'utf8',
      );
      const written = updateWorkstationDocument(dataDir, (current) => ({
        ...current,
        launchedAppVersion: '1.0.0',
      }));
      assert.equal(written.launchedAppVersion, '1.0.0');
      assert.equal(fs.existsSync(lock), false);

      const document = readWorkstationDocument(dataDir);
      assert.equal(document.launchedAppVersion, '1.0.0');
      assert.equal((document.backup as { enabled?: boolean }).enabled, false);
      assert.equal((document.window as { x?: number }).x, 1);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
