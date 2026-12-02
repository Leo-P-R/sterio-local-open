/**
 * Règles pures de la coquille : chemins, navigation, fenêtres, journaux,
 * téléchargements. Electron n’est pas chargé ici.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readWorkstationConfig, writeWorkstationConfig } from './config-file.js';
import {
  downloadDestination,
  safeDownloadFilename,
  shouldOpenDownloadedFile,
  shouldOpenPrintedFile,
} from './download-policy.js';
import { LOG_MAX_BYTES, openLogFile } from './log-file.js';
import { classifyNavigation } from './navigation.js';
import { buildMenuTemplate } from './menu.js';
import { isLocalRequestUrl, shouldAuditFetchUrl, shouldAuditTcpHost } from './network-policy.js';
import { GITHUB_LATEST_RELEASE_URL } from './version-check.js';
import { renderErrorHtml, renderSplashHtml } from './pages.js';
import { readPackageVersion, resolveResourcePaths, resolveRuntimeLocations } from './paths.js';
import { describeStartupError } from './startup-errors.js';
import { placeWindow } from './window-bounds.js';
import { MAIN_WINDOW_WEB_PREFERENCES } from './window-preferences.js';

describe('emplacements', () => {
  it('force Sterio sous appData, ou suit STERIO_DATA_DIR', () => {
    const normal = resolveRuntimeLocations({
      envDataDir: undefined,
      appDataDir: '/home/cabinet/.config',
    });
    assert.equal(normal.userData, path.join('/home/cabinet/.config', 'Sterio'));
    assert.equal(normal.dataDir, path.join(normal.userData, 'sterio-data'));

    const forced = resolveRuntimeLocations({
      envDataDir: '  /tmp/essai  ',
      appDataDir: '/home/cabinet/.config',
    });
    assert.equal(forced.dataDir, path.resolve('/tmp/essai'));
    assert.equal(forced.userData, path.join(forced.dataDir, '.electron-session'));
  });

  it('pointe les ressources empaquetées et celles du dépôt', () => {
    const packed = resolveResourcePaths({
      packaged: true,
      resourcesPath: '/app/resources',
      bundleDir: '/app/pack',
    });
    assert.equal(packed.clientDistDir, path.join('/app/resources', 'client'));
    assert.equal(packed.migrationsDir, path.join('/app/resources', 'migrations'));
    assert.equal(packed.assetsDir, path.join('/app/resources', 'assets'));

    const dev = resolveResourcePaths({
      packaged: false,
      resourcesPath: '/ignored',
      bundleDir: '/depot/desktop/pack',
    });
    assert.equal(dev.clientDistDir, path.join('/depot', 'client', 'dist'));
    assert.equal(dev.migrationsDir, path.join('/depot', 'server', 'src', 'db', 'migrations'));
  });

  it('lit la version du paquet', () => {
    assert.equal(readPackageVersion('{"version":"0.1.0"}'), '0.1.0');
    assert.throws(() => readPackageVersion('{"name":"sterio"}'), /version/i);
  });
});

describe('menu', () => {
  it('place Aide de Stério en tête du menu Aide, avec F1', () => {
    const template = buildMenuTemplate({
      platform: 'linux',
      showHelp: () => undefined,
      showAbout: () => undefined,
      openDataDir: () => undefined,
      openLogsDir: () => undefined,
    });
    const help = template.find((item) => item.label === 'Aide');
    const submenu = help?.submenu;
    assert.ok(Array.isArray(submenu));
    const first = submenu[0];
    assert.equal(first && 'label' in first ? first.label : '', 'Aide de Stério');
    assert.equal(first && 'accelerator' in first ? first.accelerator : '', 'F1');
  });
});

describe('navigation', () => {
  const origin = 'http://127.0.0.1:4312';

  it('garde l’origine locale, ouvre https, refuse le reste', () => {
    assert.equal(classifyNavigation(`${origin}/parametres`, origin), 'allow');
    assert.equal(classifyNavigation(`blob:${origin}/uuid`, origin), 'allow');
    assert.equal(classifyNavigation('https://github.com/Leo-P-R/sterio-local-open', origin), 'external');
    assert.equal(classifyNavigation('mailto:bonjour@sterio.cloud', origin), 'external');
    assert.equal(
      classifyNavigation('mailto:bonjour@sterio.cloud?subject=Aide', origin),
      'external',
    );
    assert.equal(classifyNavigation('mailto:bonjour@sterio.cloud?cc=autre@example.com', origin), 'deny');
    assert.equal(classifyNavigation('mailto:bonjour@sterio.cloud?bcc=autre@example.com', origin), 'deny');
    assert.equal(classifyNavigation('mailto:autre@example.com', origin), 'deny');
    assert.equal(classifyNavigation('mailto:bonjour@sterio.cloud.evil', origin), 'deny');
    assert.equal(
      classifyNavigation('mailto:bonjour@sterio.cloud,autre@example.com', origin),
      'deny',
    );
    assert.equal(classifyNavigation('http://evil.example/x', origin), 'deny');
    assert.equal(classifyNavigation('file:///etc/passwd', origin), 'deny');
    assert.equal(classifyNavigation('sterio://journaux', origin), 'deny');
    assert.equal(classifyNavigation('pas une url', origin), 'deny');
  });
});

describe('réseau', () => {
  it('ne compte pas la boucle locale comme une sortie', () => {
    assert.equal(isLocalRequestUrl('http://127.0.0.1:9/api/health'), true);
    assert.equal(isLocalRequestUrl('http://localhost:9/'), true);
    assert.equal(isLocalRequestUrl('blob:http://127.0.0.1:9/abc'), true);
    assert.equal(isLocalRequestUrl('file:///tmp/a.html'), true);
    assert.equal(isLocalRequestUrl('devtools://devtools/bundled/inspector.html'), true);
    assert.equal(isLocalRequestUrl('https://example.com/'), false);
    assert.equal(isLocalRequestUrl('tcp://exemple.test'), false);
    assert.equal(isLocalRequestUrl('::pas-une-url'), false);
  });

  it('n’autorise que la release GitHub sur macOS', () => {
    assert.equal(shouldAuditFetchUrl(GITHUB_LATEST_RELEASE_URL, 'darwin'), false);
    assert.equal(shouldAuditFetchUrl(GITHUB_LATEST_RELEASE_URL, 'linux'), true);
    assert.equal(shouldAuditFetchUrl(GITHUB_LATEST_RELEASE_URL, 'win32'), true);
    assert.equal(shouldAuditFetchUrl('https://example.com/', 'darwin'), true);
    assert.equal(shouldAuditFetchUrl('http://127.0.0.1:9/api/health', 'darwin'), false);
    assert.equal(shouldAuditTcpHost('exterieur.example', true), false);
    assert.equal(shouldAuditTcpHost('exterieur.example', false), true);
    assert.equal(shouldAuditTcpHost('127.0.0.1', false), false);
  });
});

describe('fenêtre', () => {
  const area = { x: 0, y: 0, width: 1600, height: 1000 };

  it('centre par défaut et ramène une position hors écran', () => {
    const fresh = placeWindow(undefined, area);
    assert.equal(fresh.width, 1280);
    assert.equal(fresh.height, 800);
    assert.ok(fresh.x > 0 && fresh.y > 0);

    const parked = placeWindow({ x: 5000, y: 5000, width: 1100, height: 700 }, area);
    assert.ok(parked.x + parked.width > area.x);
    assert.ok(parked.x < area.width);
    assert.equal(parked.width, 1100);
  });

  it('isole le rendu : sandbox, sans Node, sans preload, sans IPC', () => {
    assert.equal(MAIN_WINDOW_WEB_PREFERENCES.sandbox, true);
    assert.equal(MAIN_WINDOW_WEB_PREFERENCES.nodeIntegration, false);
    assert.equal(MAIN_WINDOW_WEB_PREFERENCES.contextIsolation, true);
    assert.equal('preload' in MAIN_WINDOW_WEB_PREFERENCES, false);

    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
    const forbidden = /ipcMain|ipcRenderer|contextBridge|preload:\s*['"]/;
    const offenders: string[] = [];
    for (const name of fs.readdirSync(src)) {
      if (!name.endsWith('.ts') || name.endsWith('.test.ts')) {
        continue;
      }
      const source = fs.readFileSync(path.join(src, name), 'utf8');
      if (forbidden.test(source)) {
        offenders.push(name);
      }
    }
    assert.deepEqual(offenders, []);
  });
});

describe('téléchargements', () => {
  it('fixe le chemin tout de suite, sans mettre le téléchargement en pause', () => {
    const source = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), 'downloads.ts'),
      'utf8',
    );
    assert.match(source, /setSavePath/);
    assert.doesNotMatch(source, /item\.pause\(/);
    assert.doesNotMatch(source, /item\.resume\(/);
  });

  it('propose le dernier dossier, ou le dossier forcé sans boîte', () => {
    const asked = downloadDestination({
      filename: 'etiquettes/cycle.pdf',
      lastDirectory: '/home/cabinet/Téléchargements',
    });
    assert.equal(asked.interactive, true);
    assert.equal(asked.defaultPath, path.join('/home/cabinet/Téléchargements', 'cycle.pdf'));

    const forced = downloadDestination({
      filename: 'mauvais:nom?.pdf',
      lastDirectory: '/ignored',
      forcedDirectory: '/tmp/dl',
    });
    assert.equal(forced.interactive, false);
    assert.equal(path.basename(forced.defaultPath), 'mauvais_nom_.pdf');
    assert.equal(shouldOpenDownloadedFile(forced.defaultPath, forced.interactive), false);
    assert.equal(shouldOpenDownloadedFile('/tmp/a.PDF', true), false);
    assert.equal(shouldOpenDownloadedFile('/tmp/a.csv', true), false);
    assert.equal(shouldOpenPrintedFile(false), true);
    assert.equal(shouldOpenPrintedFile(true), false);
    assert.equal(safeDownloadFilename(''), 'fichier');
  });
});

describe('journaux et configuration', () => {
  it('borne le journal et ignore un config.json illisible', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-log-'));
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-cfg-'));
    try {
      const log = openLogFile(dir);
      log.write('a'.repeat(LOG_MAX_BYTES - 10));
      log.write('b'.repeat(100));
      assert.ok(fs.existsSync(path.join(dir, 'sterio.1.log')));
      assert.ok(fs.statSync(path.join(dir, 'sterio.log')).size < 1000);

      fs.writeFileSync(path.join(data, 'config.json'), '{cassé', 'utf8');
      assert.deepEqual(readWorkstationConfig(data), {});
      writeWorkstationConfig(data, {
        window: { x: 1, y: 2, width: 1000, height: 700, maximized: false },
        lastDownloadDir: '/tmp/dl',
      });
      const read = readWorkstationConfig(data);
      assert.equal(read.window?.width, 1000);
      assert.equal(read.lastDownloadDir, '/tmp/dl');

      fs.writeFileSync(
        path.join(data, 'config.json'),
        `${JSON.stringify({
          backup: { enabled: false, retainCount: 4 },
          launchedAppVersion: '1.2.3',
          window: { x: 1, y: 2, width: 400, height: 300 },
        })}\n`,
        'utf8',
      );
      writeWorkstationConfig(data, {
        window: { x: 8, y: 9, width: 900, height: 600, maximized: true },
        lastDownloadDir: '/tmp/dl',
      });
      const preserved = JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')) as {
        backup?: { enabled?: boolean; retainCount?: number };
        launchedAppVersion?: string;
        window?: { width?: number };
      };
      assert.equal(preserved.backup?.enabled, false);
      assert.equal(preserved.backup?.retainCount, 4);
      assert.equal(preserved.launchedAppVersion, '1.2.3');
      assert.equal(preserved.window?.width, 900);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(data, { recursive: true, force: true });
    }
  });
});

describe('échec de démarrage', () => {
  it('explique un dossier non inscriptible et une base refusée', () => {
    const denied = Object.assign(new Error('EACCES'), { code: 'EACCES' });
    assert.match(describeStartupError(denied), /droits d’accès/);
    assert.match(
      describeStartupError(new Error('La base a été créée par PGlite 0.3.16')),
      /PGlite 0\.3\.16/,
    );
    assert.match(
      describeStartupError(
        new Error(
          'La copie de sécurité avant mise à jour a échoué. Stério n’ouvrira pas la base. Aucune donnée n’a été modifiée.',
        ),
      ),
      /n’ouvrira pas/,
    );
    const html = renderErrorHtml('Ligne 1\n<script>');
    assert.match(html, /Ouvrir le dossier des journaux/);
    assert.match(html, /sterio:\/\/journaux/);
    assert.doesNotMatch(html, /<script>/);
    assert.match(renderSplashHtml(), /Démarrage de Stério/);
  });
});
