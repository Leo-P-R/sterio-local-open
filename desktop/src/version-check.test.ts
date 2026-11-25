/**
 * Comparaison de versions, libellé du bandeau, délai de 24 heures,
 * lecture du tag et persistance de `updateCheck`. Aucun appel réseau :
 * le `fetch` est toujours une doublure.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { writeWorkstationConfig } from './config-file.js';
import {
  DOWNLOAD_PAGE_URL,
  GITHUB_LATEST_RELEASE_URL,
  RELEASE_REQUEST_TIMEOUT_MS,
  UPDATE_CHECK_INTERVAL_MS,
  createVersionCheckController,
  isNewerRelease,
  isVersionCheckRequest,
  readLatestReleaseTag,
  readUpdateCheck,
  shouldRunScheduledCheck,
  updateBannerLabel,
  versionWithoutPrefix,
  writeUpdateCheck,
} from './version-check.js';
import {
  readWorkstationDocument,
  updateWorkstationDocument,
} from '../../server/src/desktop/workstation-file.js';

const RELEASE_URL = 'https://api.github.com/repos/Leo-P-R/sterio-local-open/releases/latest';

function header(init: RequestInit | undefined, name: string): string | undefined {
  const headers = init?.headers;
  if (!headers || headers instanceof Headers || Array.isArray(headers)) {
    return undefined;
  }
  return (headers as Record<string, string>)[name];
}

describe('comparaison de versions', () => {
  it('compare les numéros, le préfixe v et les préversions', () => {
    assert.equal(isNewerRelease('0.1.0', '0.9.0'), true);
    assert.equal(isNewerRelease('0.9.0', 'v0.9.0'), false);
    assert.equal(isNewerRelease('v0.9.0', '0.9.0'), false);
    assert.equal(isNewerRelease('0.9.0', '0.10.0'), true);
    assert.equal(isNewerRelease('0.10.0', '0.9.0'), false);
    assert.equal(isNewerRelease('1.0.0', '0.9.9'), false);
    assert.equal(isNewerRelease('0.9.0', '0.9.0-beta'), false);
    assert.equal(isNewerRelease('0.9.0-beta', '0.9.0'), true);
    assert.equal(isNewerRelease('0.9.0-beta', '0.9.0-alpha'), false);
    assert.equal(isNewerRelease('0.9.0-alpha', '0.9.0-beta'), false);
    assert.equal(isNewerRelease('0.9.0', 'brouillon'), false);
    assert.equal(isNewerRelease('brouillon', '0.9.0'), false);
    assert.equal(versionWithoutPrefix('v1.2.3'), '1.2.3');
    assert.equal(versionWithoutPrefix('1.2.3'), '1.2.3');
    assert.equal(updateBannerLabel('1.2.3'), 'Version 1.2.3 disponible');
  });
});

describe('délai de 24 heures', () => {
  it('relance si l’horodatage manque, est illisible, ou a 24 heures', () => {
    const now = Date.parse('2026-11-22T12:00:00.000Z');
    assert.equal(UPDATE_CHECK_INTERVAL_MS, 24 * 60 * 60 * 1000);
    assert.equal(shouldRunScheduledCheck(null, now), true);
    assert.equal(shouldRunScheduledCheck('pas une date', now), true);
    assert.equal(
      shouldRunScheduledCheck(new Date(now - UPDATE_CHECK_INTERVAL_MS + 1).toISOString(), now),
      false,
    );
    assert.equal(
      shouldRunScheduledCheck(new Date(now - UPDATE_CHECK_INTERVAL_MS).toISOString(), now),
      true,
    );
    assert.equal(shouldRunScheduledCheck(new Date(now - 23 * 60 * 60 * 1000).toISOString(), now), false);
  });
});

describe('prédicat réseau', () => {
  it('n’accepte que l’URL exacte sur macOS', () => {
    assert.equal(GITHUB_LATEST_RELEASE_URL, RELEASE_URL);
    assert.equal(DOWNLOAD_PAGE_URL, 'https://sterio.cloud/telechargement');
    assert.equal(isVersionCheckRequest(RELEASE_URL, 'darwin'), true);
    assert.equal(isVersionCheckRequest(RELEASE_URL, 'linux'), false);
    assert.equal(isVersionCheckRequest(RELEASE_URL, 'win32'), false);
    assert.equal(isVersionCheckRequest('https://example.com/releases/latest', 'darwin'), false);
    assert.equal(isVersionCheckRequest(`${RELEASE_URL}?cache=1`, 'darwin'), false);
  });
});

describe('lecture du tag', () => {
  it('renvoie tag_name sur un 200 et ignore le reste, sans réseau réel', async () => {
    const original = globalThis.fetch;
    const logs: string[] = [];
    const log = console.log;
    const error = console.error;
    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };
    console.error = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };
    globalThis.fetch = async () => {
      throw new Error('le test ne doit pas appeler le réseau');
    };

    try {
      let seenUrl = '';
      let seenInit: RequestInit | undefined;
      const ok = await readLatestReleaseTag(async (input, init) => {
        seenUrl = String(input);
        seenInit = init;
        return new Response(JSON.stringify({ tag_name: 'v1.2.3' }), { status: 200 });
      });
      assert.equal(ok, 'v1.2.3');
      assert.equal(seenUrl, RELEASE_URL);
      assert.equal(seenInit?.method, 'GET');
      assert.equal(header(seenInit, 'User-Agent'), 'Sterio');
      assert.equal(header(seenInit, 'Accept'), 'application/vnd.github+json');
      assert.equal(header(seenInit, 'X-GitHub-Api-Version'), '2022-11-28');
      assert.ok(seenInit?.signal);
      assert.equal(RELEASE_REQUEST_TIMEOUT_MS, 8_000);

      const missing = await readLatestReleaseTag(async () => new Response('{}', { status: 404 }));
      assert.equal(missing, null);

      const rejected = await readLatestReleaseTag(async () => {
        throw new Error('hors ligne');
      });
      assert.equal(rejected, null);

      const empty = await readLatestReleaseTag(
        async () => new Response(JSON.stringify({}), { status: 200 }),
      );
      assert.equal(empty, null);

      const broken = await readLatestReleaseTag(async () => new Response('pas du json', { status: 200 }));
      assert.equal(broken, null);
      assert.deepEqual(logs, []);
    } finally {
      globalThis.fetch = original;
      console.log = log;
      console.error = error;
    }
  });
});

describe('contrôle en mémoire', () => {
  it('ne contacte pas GitHub hors macOS', async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-maj-'));
    let calls = 0;
    try {
      const controller = createVersionCheckController({
        appVersion: '0.9.0',
        platform: 'linux',
        dataDir: data,
        fetchImpl: async () => {
          calls += 1;
          throw new Error('aucune requête attendue');
        },
      });
      const status = await controller.checkForUpdate({ manual: true });
      assert.equal(calls, 0);
      assert.equal(status.supported, false);
      assert.equal(status.state, 'unsupported');
      assert.equal(status.availableVersion, null);
      assert.equal(status.downloadPageUrl, DOWNLOAD_PAGE_URL);
      assert.equal(controller.getStatus().state, 'unsupported');
    } finally {
      fs.rmSync(data, { recursive: true, force: true });
    }
  });

  it('restaure un contrôle récent et ne rappelle GitHub que si on force', async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-maj-'));
    const now = new Date('2026-11-22T12:00:00.000Z');
    let calls = 0;
    let wrapped = 0;
    try {
      writeUpdateCheck(data, { checkedAt: now.toISOString(), availableVersion: '1.2.3' });
      const controller = createVersionCheckController({
        appVersion: '0.9.0',
        platform: 'darwin',
        dataDir: data,
        now: () => now,
        fetchImpl: async () => {
          calls += 1;
          return new Response(JSON.stringify({ tag_name: 'v1.2.3' }), { status: 200 });
        },
        withTraffic: async <T>(action: () => Promise<T>): Promise<T> => {
          wrapped += 1;
          return action();
        },
      });
      assert.equal(controller.getStatus().state, 'available');
      assert.equal(controller.getStatus().availableVersion, '1.2.3');
      const skipped = await controller.checkForUpdate({ manual: false });
      assert.equal(skipped.state, 'available');
      assert.equal(calls, 0);
      assert.equal(wrapped, 0);

      const forced = await controller.checkForUpdate({ manual: true });
      assert.equal(calls, 1);
      assert.equal(wrapped, 1);
      assert.equal(forced.state, 'available');
      assert.equal(forced.availableVersion, '1.2.3');
    } finally {
      fs.rmSync(data, { recursive: true, force: true });
    }
  });

  it('garde la version connue si le réseau échoue et n’avance pas checkedAt', async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-maj-'));
    const checkedAt = '2026-11-20T12:00:00.000Z';
    const now = new Date('2026-11-22T12:00:00.000Z');
    let fail: (error: Error) => void = () => undefined;
    try {
      updateWorkstationDocument(data, () => ({
        backup: { enabled: false, retainCount: 4 },
        updateCheck: { checkedAt, availableVersion: 'v1.2.3' },
      }));
      const controller = createVersionCheckController({
        appVersion: '0.9.0',
        platform: 'darwin',
        dataDir: data,
        now: () => now,
        fetchImpl: () =>
          new Promise<Response>((_resolve, reject) => {
            fail = reject;
          }),
      });
      assert.equal(controller.getStatus().state, 'pending');
      assert.equal(controller.getStatus().availableVersion, '1.2.3');

      const pending = controller.checkForUpdate({ manual: false });
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(controller.getStatus().state, 'pending');
      assert.equal(controller.getStatus().availableVersion, '1.2.3');
      fail(new Error('hors ligne'));

      const status = await pending;
      assert.equal(status.state, 'available');
      assert.equal(status.availableVersion, '1.2.3');
      assert.equal(readUpdateCheck(data)?.checkedAt, checkedAt);
      const doc = readWorkstationDocument(data);
      assert.equal((doc.backup as { retainCount?: number }).retainCount, 4);
    } finally {
      fs.rmSync(data, { recursive: true, force: true });
    }
  });

  it('écrit la version trouvée sans effacer une sauvegarde', async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-maj-'));
    const now = new Date('2026-11-22T12:00:00.000Z');
    try {
      updateWorkstationDocument(data, () => ({
        backup: { enabled: true, retainCount: 3 },
      }));
      const controller = createVersionCheckController({
        appVersion: '0.9.0',
        platform: 'darwin',
        dataDir: data,
        now: () => now,
        fetchImpl: async () => new Response(JSON.stringify({ tag_name: 'v1.2.3' }), { status: 200 }),
      });
      const status = await controller.checkForUpdate({ manual: false });
      assert.equal(status.state, 'available');
      assert.equal(status.availableVersion, '1.2.3');
      assert.equal(updateBannerLabel(status.availableVersion ?? ''), 'Version 1.2.3 disponible');
      const doc = readWorkstationDocument(data);
      assert.deepEqual(doc.updateCheck, {
        checkedAt: now.toISOString(),
        availableVersion: '1.2.3',
      });
      assert.deepEqual(doc.backup, { enabled: true, retainCount: 3 });
    } finally {
      fs.rmSync(data, { recursive: true, force: true });
    }
  });

  it('retient qu’aucune version plus récente n’est publiée', async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-maj-'));
    const now = new Date('2026-11-22T12:00:00.000Z');
    try {
      const controller = createVersionCheckController({
        appVersion: '0.9.0',
        platform: 'darwin',
        dataDir: data,
        now: () => now,
        fetchImpl: async () => new Response(JSON.stringify({ tag_name: 'v0.9.0' }), { status: 200 }),
      });
      const status = await controller.checkForUpdate({ manual: true });
      assert.equal(status.state, 'current');
      assert.equal(status.availableVersion, null);
      assert.deepEqual(readUpdateCheck(data), {
        checkedAt: now.toISOString(),
        availableVersion: null,
      });
    } finally {
      fs.rmSync(data, { recursive: true, force: true });
    }
  });
});

describe('document du poste', () => {
  it('conserve updateCheck quand la fenêtre est réécrite', () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-maj-'));
    try {
      updateWorkstationDocument(data, () => ({
        backup: { enabled: false, retainCount: 4 },
        launchedAppVersion: '0.9.0',
      }));
      const checkedAt = '2026-11-22T08:00:00.000Z';
      writeUpdateCheck(data, { checkedAt, availableVersion: '1.2.3' });
      writeWorkstationConfig(data, {
        window: { x: 4, y: 5, width: 800, height: 600, maximized: false },
      });
      const doc = readWorkstationDocument(data);
      assert.deepEqual(doc.updateCheck, { checkedAt, availableVersion: '1.2.3' });
      assert.deepEqual(doc.backup, { enabled: false, retainCount: 4 });
      assert.equal(doc.launchedAppVersion, '0.9.0');
      assert.equal((doc.window as { width?: number }).width, 800);
    } finally {
      fs.rmSync(data, { recursive: true, force: true });
    }
  });
});
