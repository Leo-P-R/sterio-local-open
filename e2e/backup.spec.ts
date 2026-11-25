/**
 * Sauvegarde automatique, effacement du dossier de données, restauration proposée.
 *
 * Le dossier de sauvegarde est le frère `sauvegardes` posé par `launchSterio`.
 * On ne supprime que le dossier de données : les archives doivent survivre.
 */

import fs from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import {
  closeSterio,
  launchSterio,
  readNetworkLog,
  removeLaunchDir,
  repoRoot,
  type LaunchedApp,
} from './launch.js';

const screenshotsDir = path.join(repoRoot, 'e2e-results', 'screenshots');

async function shot(page: Page, name: string): Promise<void> {
  fs.mkdirSync(screenshotsDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotsDir, name), fullPage: true });
}

function assertQuietNetwork(launched: LaunchedApp): void {
  const log = readNetworkLog(launched.dataDir);
  expect(log, `journal réseau :\n${log}`).toBe('');
  expect(launched.externalRequests, launched.externalRequests.join('\n')).toEqual([]);
}

/** Supprime le dossier de données, pas son parent (les sauvegardes y restent). */
async function removeOnlyDataDir(dataDir: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'ENOTEMPTY') {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  throw lastError;
}

test('sauvegarder, effacer les données, restaurer le cycle proposé', async () => {
  const launched = await launchSterio();
  const { app, page } = launched;

  try {
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
      timeout: 120_000,
    });

    await page.getByRole('link', { name: 'Dispositifs' }).click();
    await page.getByRole('button', { name: 'Nouveau dispositif' }).click();
    const deviceDialog = page.getByRole('dialog');
    await deviceDialog.getByLabel('Nom').fill('Turbine test');
    await deviceDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Turbine test', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Stérilisateurs' }).click();
    await page.getByRole('button', { name: 'Nouveau stérilisateur' }).click();
    const sterilizerDialog = page.getByRole('dialog');
    await sterilizerDialog.getByLabel('Nom').fill('Autoclave test');
    await sterilizerDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Autoclave test', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Opérateurs' }).click();
    await page.getByRole('button', { name: 'Nouvel opérateur' }).click();
    const operatorDialog = page.getByRole('dialog');
    await operatorDialog.getByLabel('Nom').fill('Dr Test');
    await operatorDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Dr Test', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Étiquettes' }).click();
    await expect(page.getByRole('heading', { name: 'Étiquettes' })).toBeVisible();
    await page.getByLabel('Opérateur').selectOption({ label: 'Dr Test' });
    await page.getByLabel('Stérilisateur').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByRole('button', { name: 'Ajouter un Turbine test' }).click();
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByLabel('Je confirme que les 5 points ci-dessus sont respectés').check();
    await page.getByRole('button', { name: 'Valider le cycle' }).click();
    await expect(page.getByRole('button', { name: 'Télécharger les étiquettes' })).toBeVisible({
      timeout: 60_000,
    });

    await page.getByRole('link', { name: 'Paramètres' }).click();
    await expect(page.getByRole('heading', { name: 'Sauvegardes automatiques' })).toBeVisible();
    await shot(page, '10-parametres-sauvegardes.png');
    await page.getByRole('button', { name: 'Sauvegarder maintenant' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Sauvegarde enregistrée.' })).toBeVisible({
      timeout: 120_000,
    });

    const archives = fs
      .readdirSync(launched.backupDir)
      .filter((name) => /^sterio-sauvegarde-\d{8}-\d{6}\.zip$/.test(name));
    expect(archives.length).toBeGreaterThan(0);

    assertQuietNetwork(launched);
    await closeSterio(app);
    await removeOnlyDataDir(launched.dataDir);
    expect(fs.existsSync(launched.backupDir)).toBe(true);
    expect(archives.every((name) => fs.existsSync(path.join(launched.backupDir, name)))).toBe(true);

    const again = await launchSterio({
      dataDir: launched.dataDir,
      downloadDir: launched.downloadDir,
    });
    try {
      await expect(again.page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
        timeout: 120_000,
      });
      const offer = again.page.getByRole('dialog', { name: 'Restaurer la dernière sauvegarde ?' });
      await expect(offer).toBeVisible({ timeout: 30_000 });
      await shot(again.page, '11-proposition-restauration.png');
      await offer.getByRole('button', { name: 'Restaurer' }).click();
      await expect(again.page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
        timeout: 120_000,
      });
      await expect(again.page.getByRole('cell', { name: 'Autoclave test', exact: true })).toBeVisible({
        timeout: 120_000,
      });
      await shot(again.page, '12-apres-restauration.png');
      assertQuietNetwork(again);
    } finally {
      await closeSterio(again.app);
    }
  } finally {
    await closeSterio(app);
    await removeLaunchDir(launched.dataDir);
  }
});
