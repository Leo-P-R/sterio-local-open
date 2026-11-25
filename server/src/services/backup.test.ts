/**
 * Sauvegardes automatiques : échéance, rotation, publication, dossier
 * inaccessible, refus d’import et réimport d’une archive produite ici.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { eq } from 'drizzle-orm';
import * as yauzl from 'yauzl';

import { buildApp } from '../app.js';
import { createNeutralDesktopBridge } from '../desktop/bridge.js';
import { readWorkstationDocument } from '../desktop/workstation-file.js';
import { mountTestDatabase, unmountTestDatabase } from '../db/index.js';
import { devices } from '../db/schema.js';
import { createTestDb, type TestDbHandle } from '../db/test-db.js';
import { createDevice } from './devices.js';
import { cleanupExportTempDir, formatExportTimestamp, buildExportArchive } from './export.js';
import { restoreFromArchive } from './import.js';
import { acquireRestoreLock, releaseRestoreLock } from './restore-lock.js';
import {
  BACKUP_MIN_SUCCESS_AGE_MS,
  BACKUP_STALE_MS,
  BackupFailure,
  buildBackupAlert,
  classifyBackupError,
  findLatestStampedBackup,
  getBackupStatus,
  isBackupDue,
  publishVerifiedZip,
  readBackupSettings,
  rotateBackupFiles,
  runManualBackup,
  runPreImportBackup,
  restoreLatestBackup,
  runScheduledBackup,
  startBackupScheduler,
  sweepStalePartials,
  updateBackupSettings,
  dismissRestoreOffer,
  type BackupRunContext,
} from './backup.js';

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function removeDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

function backupNames(directory: string): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory).filter((name) => name.startsWith('sterio-sauvegarde-'));
}

async function zipDataContains(zipPath: string, needle: string): Promise<boolean> {
  const zipfile = await yauzl.openPromise(zipPath, { lazyEntries: true });
  try {
    for await (const entry of zipfile.eachEntry()) {
      if (entry.fileName !== 'data.json') {
        continue;
      }
      const stream = await zipfile.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
      }
      return Buffer.concat(chunks).toString('utf8').includes(needle);
    }
    return false;
  } finally {
    zipfile.close();
  }
}

function context(handle: TestDbHandle, dataDir: string, backupDir: string): BackupRunContext {
  return {
    dataDir,
    userId: handle.userId,
    defaultDirectory: backupDir,
    db: handle.db,
  };
}

describe('échéance et alerte', () => {
  const now = new Date('2026-11-22T12:00:00.000Z');

  it('est due sans succès, après 20 h, et pas avant, ni si c’est désactivé ou en restauration', () => {
    assert.equal(
      isBackupDue({ enabled: true, lastSuccessAt: null, now, restoreInProgress: false }),
      true,
    );
    assert.equal(
      isBackupDue({ enabled: false, lastSuccessAt: null, now, restoreInProgress: false }),
      false,
    );
    assert.equal(
      isBackupDue({ enabled: true, lastSuccessAt: null, now, restoreInProgress: true }),
      false,
    );
    const recent = new Date(now.getTime() - BACKUP_MIN_SUCCESS_AGE_MS + 1).toISOString();
    assert.equal(
      isBackupDue({ enabled: true, lastSuccessAt: recent, now, restoreInProgress: false }),
      false,
    );
    const due = new Date(now.getTime() - BACKUP_MIN_SUCCESS_AGE_MS).toISOString();
    assert.equal(
      isBackupDue({ enabled: true, lastSuccessAt: due, now, restoreInProgress: false }),
      true,
    );
  });

  it('n’alerte pas au premier lancement, signale l’échec, puis une sauvegarde de plus de 7 jours', () => {
    assert.equal(
      buildBackupAlert(
        { enabled: true, lastResult: null, lastSuccessAt: null, lastErrorMessage: null },
        now,
      ),
      null,
    );
    const failed = buildBackupAlert(
      {
        enabled: true,
        lastResult: 'failed',
        lastSuccessAt: new Date(now.getTime() - BACKUP_STALE_MS - 1).toISOString(),
        lastErrorMessage: 'Le dossier de sauvegarde est introuvable.',
      },
      now,
    );
    assert.equal(failed?.reason, 'failed');
    assert.match(failed?.message ?? '', /introuvable/);

    assert.equal(
      buildBackupAlert(
        {
          enabled: true,
          lastResult: 'success',
          lastSuccessAt: new Date(now.getTime() - BACKUP_STALE_MS).toISOString(),
          lastErrorMessage: null,
        },
        now,
      ),
      null,
    );
    const stale = buildBackupAlert(
      {
        enabled: true,
        lastResult: 'success',
        lastSuccessAt: new Date(now.getTime() - BACKUP_STALE_MS - 1).toISOString(),
        lastErrorMessage: null,
      },
      now,
    );
    assert.equal(stale?.reason, 'stale');
    assert.match(stale?.message ?? '', /plus de 7 jours/);
    assert.equal(
      buildBackupAlert(
        {
          enabled: false,
          lastResult: 'success',
          lastSuccessAt: new Date(now.getTime() - BACKUP_STALE_MS - 1).toISOString(),
          lastErrorMessage: null,
        },
        now,
      ),
      null,
    );
  });

  it('retombe sur les défauts quand le fichier contient des valeurs invalides', () => {
    const dataDir = tempDir('sterio-backup-read-');
    try {
      fs.writeFileSync(
        path.join(dataDir, 'config.json'),
        `${JSON.stringify({ backup: { retainCount: 99, directory: '  ' } })}\n`,
      );
      const settings = readBackupSettings(dataDir);
      assert.equal(settings.enabled, true);
      assert.equal(settings.retainCount, 10);
      assert.equal(settings.directory, null);
      assert.equal(settings.lastResult, null);
    } finally {
      removeDir(dataDir);
    }
  });
});

describe('fichiers de sauvegarde', () => {
  it('ne garde que les 10 archives les plus récentes et ne touche pas au reste', () => {
    const root = tempDir('sterio-backup-rotate-');
    const backupDir = path.join(root, 'sauvegardes');
    const outside = path.join(root, 'ailleurs');
    fs.mkdirSync(backupDir);
    fs.mkdirSync(outside);
    try {
      fs.writeFileSync(path.join(outside, 'precieux.txt'), 'garder');
      fs.writeFileSync(path.join(backupDir, 'notes.zip'), 'notes');
      fs.writeFileSync(path.join(backupDir, 'sterio-export-20260101-000000.zip'), 'export');
      fs.writeFileSync(path.join(backupDir, 'lire-moi.txt'), 'texte');
      fs.mkdirSync(path.join(backupDir, 'sterio-sauvegarde-20990101-000000.zip'));
      let symlinkCreated = false;
      try {
        fs.symlinkSync(
          path.join(outside, 'precieux.txt'),
          path.join(backupDir, 'sterio-sauvegarde-20990103-000000.zip'),
        );
        symlinkCreated = true;
      } catch {
        symlinkCreated = false;
      }
      for (let index = 1; index <= 12; index += 1) {
        const stamp = String(index).padStart(6, '0');
        fs.writeFileSync(path.join(backupDir, `sterio-sauvegarde-20260101-${stamp}.zip`), 'x');
      }

      rotateBackupFiles(backupDir, 10);

      for (let index = 1; index <= 2; index += 1) {
        const stamp = String(index).padStart(6, '0');
        assert.equal(
          fs.existsSync(path.join(backupDir, `sterio-sauvegarde-20260101-${stamp}.zip`)),
          false,
        );
      }
      for (let index = 3; index <= 12; index += 1) {
        const stamp = String(index).padStart(6, '0');
        assert.equal(
          fs.existsSync(path.join(backupDir, `sterio-sauvegarde-20260101-${stamp}.zip`)),
          true,
        );
      }
      assert.equal(fs.readFileSync(path.join(backupDir, 'notes.zip'), 'utf8'), 'notes');
      assert.equal(
        fs.readFileSync(path.join(backupDir, 'sterio-export-20260101-000000.zip'), 'utf8'),
        'export',
      );
      assert.equal(fs.readFileSync(path.join(backupDir, 'lire-moi.txt'), 'utf8'), 'texte');
      assert.equal(
        fs.statSync(path.join(backupDir, 'sterio-sauvegarde-20990101-000000.zip')).isDirectory(),
        true,
      );
      if (symlinkCreated) {
        assert.equal(
          fs.lstatSync(path.join(backupDir, 'sterio-sauvegarde-20990103-000000.zip')).isSymbolicLink(),
          true,
        );
      }
      assert.equal(fs.readFileSync(path.join(outside, 'precieux.txt'), 'utf8'), 'garder');
    } finally {
      removeDir(root);
    }
  });

  it('ne balaie que les partiels trop anciens', () => {
    const backupDir = tempDir('sterio-backup-partial-');
    try {
      const oldName = '.sterio-partiel-ancien12.zip';
      const freshName = '.sterio-partiel-recent12.zip';
      fs.writeFileSync(path.join(backupDir, oldName), 'vieux');
      fs.writeFileSync(path.join(backupDir, freshName), 'recent');
      fs.writeFileSync(path.join(backupDir, 'notes.zip'), 'notes');
      fs.writeFileSync(path.join(backupDir, 'sterio-partiel-sanspoint.zip'), 'non');
      const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
      fs.utimesSync(path.join(backupDir, oldName), old, old);

      sweepStalePartials(backupDir, Date.now());

      assert.equal(fs.existsSync(path.join(backupDir, oldName)), false);
      assert.equal(fs.readFileSync(path.join(backupDir, freshName), 'utf8'), 'recent');
      assert.equal(fs.readFileSync(path.join(backupDir, 'notes.zip'), 'utf8'), 'notes');
      assert.equal(fs.readFileSync(path.join(backupDir, 'sterio-partiel-sanspoint.zip'), 'utf8'), 'non');
    } finally {
      removeDir(backupDir);
    }
  });

  it('ne publie le nom final qu’après vérification, et l’efface si elle échoue', async () => {
    const backupDir = tempDir('sterio-backup-publish-');
    const source = path.join(backupDir, 'source.bin');
    const finalName = 'sterio-sauvegarde-20260101-000000.zip';
    fs.writeFileSync(source, 'pas un zip');
    try {
      let finalDuringVerify = true;
      await publishVerifiedZip(source, backupDir, finalName, {
        verify: async () => {
          finalDuringVerify = fs.existsSync(path.join(backupDir, finalName));
        },
      });
      assert.equal(finalDuringVerify, false);
      assert.equal(fs.existsSync(path.join(backupDir, finalName)), true);
      assert.equal(
        fs.readdirSync(backupDir).some((name) => name.startsWith('.sterio-partiel-')),
        false,
      );

      const rejected = path.join(backupDir, 'sterio-sauvegarde-20260101-000001.zip');
      await assert.rejects(() => publishVerifiedZip(source, backupDir, path.basename(rejected)));
      assert.equal(fs.existsSync(rejected), false);
      assert.equal(
        fs.readdirSync(backupDir).some((name) => name.startsWith('.sterio-partiel-')),
        false,
      );
    } finally {
      removeDir(backupDir);
    }
  });
});

describe('échecs de dossier', { timeout: 180_000 }, () => {
  it('classe EACCES et ENOSPC sans écrire', () => {
    const denied = classifyBackupError(Object.assign(new Error('refus'), { code: 'EACCES' }));
    assert.equal(denied.code, 'access_denied');
    assert.equal(denied.message, 'L’accès au dossier de sauvegarde est refusé.');
    const full = classifyBackupError(Object.assign(new Error('plein'), { code: 'ENOSPC' }));
    assert.equal(full.code, 'disk_full');
    assert.equal(full.message, 'Le disque est plein : la sauvegarde n’a pas pu être écrite.');
  });

  it('échoue en not_found quand le parent du dossier est un fichier', async () => {
    const handle = await createTestDb();
    const dataDir = tempDir('sterio-backup-enotdir-');
    const parent = path.join(dataDir, 'pas-un-dossier');
    fs.writeFileSync(parent, 'x');
    const backupDir = path.join(parent, 'sauvegardes');
    try {
      await assert.rejects(
        () => runManualBackup(context(handle, dataDir, backupDir)),
        (error: unknown) => error instanceof BackupFailure && error.backupCode === 'not_found',
      );
      const stored = readBackupSettings(dataDir);
      assert.equal(stored.lastResult, 'failed');
      assert.equal(stored.lastErrorCode, 'not_found');
      assert.equal(stored.lastErrorMessage, 'Le dossier de sauvegarde est introuvable.');
      assert.ok(stored.lastAttemptAt);
      assert.equal(stored.lastSuccessAt, null);
      assert.equal(fs.statSync(parent).isFile(), true);
      assert.equal(backupNames(dataDir).length, 0);
    } finally {
      await handle.pglite.close();
      removeDir(dataDir);
    }
  });
});

describe('verrou et cabinet vide', { timeout: 180_000 }, () => {
  it('refuse une sauvegarde manuelle pendant une restauration et n’archive pas un cabinet vide', async () => {
    const handle = await createTestDb();
    const dataDir = tempDir('sterio-backup-lock-');
    const backupDir = path.join(dataDir, 'sauvegardes');
    fs.mkdirSync(backupDir);
    acquireRestoreLock(handle.userId);
    try {
      await assert.rejects(
        () => runManualBackup(context(handle, dataDir, backupDir)),
        (error: unknown) => error instanceof BackupFailure && error.backupCode === 'in_progress',
      );
      assert.equal(readBackupSettings(dataDir).lastErrorCode, 'in_progress');
      assert.equal(backupNames(backupDir).length, 0);

      await runScheduledBackup(context(handle, dataDir, backupDir));
      assert.equal(backupNames(backupDir).length, 0);

      const scheduler = startBackupScheduler(context(handle, dataDir, backupDir));
      await new Promise((resolve) => setTimeout(resolve, 40));
      await scheduler.stop();
      assert.equal(backupNames(backupDir).length, 0);
    } finally {
      releaseRestoreLock(handle.userId);
      await handle.pglite.close();
      removeDir(dataDir);
    }
  });
});

describe('proposition de restauration', { timeout: 180_000 }, () => {
  let handle: TestDbHandle;
  let dataDir: string;
  let backupDir: string;

  before(async () => {
    handle = await createTestDb();
    dataDir = tempDir('sterio-backup-offer-');
    backupDir = path.join(dataDir, 'sauvegardes');
    fs.mkdirSync(backupDir);
    fs.writeFileSync(path.join(backupDir, 'sterio-sauvegarde-20261122-090700.zip'), 'archive');
    fs.writeFileSync(path.join(backupDir, 'notes.zip'), 'non');
  });

  after(async () => {
    await handle.pglite.close();
    removeDir(dataDir);
  });

  it('propose la date du nom, se tait après rejet, et se tait dès qu’un dispositif existe', async () => {
    const ctx = context(handle, dataDir, backupDir);
    const offered = await getBackupStatus(ctx);
    assert.equal(offered.restoreOffer?.filename, 'sterio-sauvegarde-20261122-090700.zip');
    assert.equal(offered.restoreOffer?.label, '22/11/2026 à 09:07');
    assert.equal(offered.alert, null);
    assert.equal(findLatestStampedBackup(backupDir)?.label, '22/11/2026 à 09:07');

    dismissRestoreOffer(dataDir);
    assert.equal((await getBackupStatus(ctx)).restoreOffer, null);

    updateBackupSettings(dataDir, { enabled: true });
    const reopened = readWorkstationDocument(dataDir);
    const backup = reopened.backup as { restoreOfferDismissed?: boolean };
    backup.restoreOfferDismissed = false;
    fs.writeFileSync(path.join(dataDir, 'config.json'), `${JSON.stringify(reopened)}\n`);

    await createDevice(handle.db, handle.userId, { name: 'Déjà là', dluDays: 30 });
    assert.equal((await getBackupStatus(ctx)).restoreOffer, null);
  });
});

describe('import protégé par une sauvegarde', { timeout: 180_000 }, () => {
  let handle: TestDbHandle;
  let dataDir: string;
  let app: Awaited<ReturnType<typeof buildApp>>;

  before(async () => {
    handle = await createTestDb();
    mountTestDatabase(handle.db);
    dataDir = tempDir('sterio-backup-import-');
    const blocker = path.join(dataDir, 'pas-un-dossier');
    fs.writeFileSync(blocker, 'x');
    app = await buildApp({
      desktop: createNeutralDesktopBridge({
        appVersion: '0.1.0',
        platform: 'linux',
        dataDir,
        logsDir: path.join(dataDir, 'logs'),
        defaultBackupDirectory: path.join(blocker, 'sauvegardes'),
      }),
    });
  });

  after(async () => {
    await app.close();
    await unmountTestDatabase();
    await handle.pglite.close();
    removeDir(dataDir);
  });

  it('refuse un nombre de sauvegardes hors limites', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/desktop/backup/settings',
      payload: { retainCount: 2 },
    });
    assert.equal(response.statusCode, 400);
    assert.match(response.json().error.message as string, /entre 3 et 60/);
  });

  it('refuse l’import si la sauvegarde préalable ne peut pas être écrite', async () => {
    await createDevice(handle.db, handle.userId, { name: 'Autre', dluDays: 30 });
      const exported = await buildExportArchive(handle.userId, { db: handle.db });
    try {
      await handle.db
        .update(devices)
        .set({ name: 'Original' })
        .where(eq(devices.userId, handle.userId));

      const boundary = '----sterio-backup-import';
      const body = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="archive"; filename="archive.zip"\r\nContent-Type: application/zip\r\n\r\n`,
        ),
        fs.readFileSync(exported.archivePath),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const response = await app.inject({
        method: 'POST',
        url: '/api/import',
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: body,
      });
      assert.equal(response.statusCode, 409);
      const json = response.json() as { error: { code: string; message: string } };
      assert.equal(json.error.code, 'BACKUP_FAILED');
      assert.match(json.error.message, /sauvegarde préalable a échoué/);
      assert.match(json.error.message, /introuvable/);
      assert.match(json.error.message, /Aucune donnée n’a été modifiée/);

      const rows = await handle.db
        .select({ name: devices.name })
        .from(devices)
        .where(eq(devices.userId, handle.userId));
      assert.deepEqual(rows.map((row) => row.name), ['Original']);
      assert.equal(backupNames(dataDir).length, 0);
    } finally {
      cleanupExportTempDir(exported.tempDir);
    }
  });
});

describe('réimport d’une sauvegarde automatique', { timeout: 180_000 }, () => {
  it('retrouve le dispositif, ignore l’activation, et attend la seconde si le nom est pris', async () => {
    const source = await createTestDb();
    const dataDir = tempDir('sterio-backup-roundtrip-');
    const backupDir = path.join(dataDir, 'sauvegardes');
    fs.mkdirSync(backupDir);
    const start = new Date(2026, 10, 22, 9, 7, 5);
    let current = start.getTime();
    const occupied = `sterio-sauvegarde-${formatExportTimestamp(start)}.zip`;
    fs.writeFileSync(path.join(backupDir, occupied), 'occupe');
    updateBackupSettings(dataDir, { enabled: false, retainCount: 10 });

    let sourceClosed = false;
    let restored: TestDbHandle | null = null;
    try {
      await createDevice(source.db, source.userId, { name: 'Turbine sauvegardée', dluDays: 90 });
      await runManualBackup({
        ...context(source, dataDir, backupDir),
        now: () => new Date(current),
        sleep: async (ms: number) => {
          current += ms;
        },
      });
      assert.equal(readBackupSettings(dataDir).enabled, false);
      assert.equal(readBackupSettings(dataDir).lastResult, 'success');
      const produced = `sterio-sauvegarde-${formatExportTimestamp(new Date(start.getTime() + 1000))}.zip`;
      assert.equal(fs.existsSync(path.join(backupDir, produced)), true);
      assert.equal(fs.readFileSync(path.join(backupDir, occupied), 'utf8'), 'occupe');

      await source.pglite.close();
      sourceClosed = true;
      restored = await createTestDb();
      await restoreFromArchive(path.join(backupDir, produced), restored.userId, { db: restored.db });
      const rows = await restored.db
        .select({ name: devices.name })
        .from(devices)
        .where(eq(devices.userId, restored.userId));
      assert.equal(rows.some((row) => row.name === 'Turbine sauvegardée'), true);
    } finally {
      if (!sourceClosed) {
        await source.pglite.close().catch(() => undefined);
      }
      if (restored) {
        await restored.pglite.close();
      }
      removeDir(dataDir);
    }
  });

  it('laisse passer la sauvegarde préalable même si le verrou de restauration est pris', async () => {
    const handle = await createTestDb();
    const dataDir = tempDir('sterio-backup-preimport-');
    const backupDir = path.join(dataDir, 'sauvegardes');
    fs.mkdirSync(backupDir);
    acquireRestoreLock(handle.userId);
    try {
      await createDevice(handle.db, handle.userId, { name: 'Avant import', dluDays: 30 });
      await runPreImportBackup(context(handle, dataDir, backupDir));
      assert.equal(backupNames(backupDir).length, 1);
      assert.equal(readBackupSettings(dataDir).lastResult, 'success');
    } finally {
      releaseRestoreLock(handle.userId);
      await handle.pglite.close();
      removeDir(dataDir);
    }
  });

  it('laisse comme archive la plus récente les données restaurées, pas la base vide', async () => {
    const source = await createTestDb();
    const dataDir = tempDir('sterio-backup-after-restore-');
    const backupDir = path.join(dataDir, 'sauvegardes');
    fs.mkdirSync(backupDir);
    let sourceClosed = false;
    let target: TestDbHandle | null = null;
    try {
      await createDevice(source.db, source.userId, { name: 'Turbine à retrouver', dluDays: 90 });
      await runManualBackup(context(source, dataDir, backupDir));
      const before = findLatestStampedBackup(backupDir);
      assert.ok(before);
      await source.pglite.close();
      sourceClosed = true;

      target = await createTestDb();
      await restoreLatestBackup(context(target, dataDir, backupDir));
      const rows = await target.db
        .select({ name: devices.name })
        .from(devices)
        .where(eq(devices.userId, target.userId));
      assert.equal(rows.some((row) => row.name === 'Turbine à retrouver'), true);

      const latest = findLatestStampedBackup(backupDir);
      assert.ok(latest);
      assert.notEqual(latest.name, before.name);
      assert.equal(
        await zipDataContains(path.join(backupDir, latest.name), 'Turbine à retrouver'),
        true,
      );
    } finally {
      if (!sourceClosed) {
        await source.pglite.close().catch(() => undefined);
      }
      if (target) {
        await target.pglite.close();
      }
      removeDir(dataDir);
    }
  });
});
