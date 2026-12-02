/**
 * Captures de la fiche Microsoft Store.
 *
 * Même parcours que les tests de bout en bout, fenêtre assez grande
 * pour le minimum Store (1366 × 768). On ne lance ce fichier que
 * lorsque `STERIO_STORE_CAPTURES=1` : les images sont ensuite
 * versionnées dans `docs/store/captures/`.
 */

import fs from 'node:fs';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { closeSterio, launchSterio, repoRoot, type LaunchedApp } from './launch.js';

const capturesDir = path.join(repoRoot, 'docs', 'store', 'captures');

function pngSize(file: string): { width: number; height: number } {
  const bytes = fs.readFileSync(file);
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error(`Pas un PNG : ${file}`);
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function shot(page: Page, name: string): Promise<void> {
  fs.mkdirSync(capturesDir, { recursive: true });
  const file = path.join(capturesDir, name);
  await page.screenshot({ path: file, fullPage: false });
  const size = pngSize(file);
  expect(size.width, name).toBeGreaterThanOrEqual(1366);
  expect(size.height, name).toBeGreaterThanOrEqual(768);
}

async function fitStoreWindow(launched: LaunchedApp): Promise<void> {
  await launched.app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) {
      return;
    }
    win.setContentSize(1600, 900);
  });
}

test('captures de la fiche Store', async () => {
  test.skip(process.env.STERIO_STORE_CAPTURES !== '1', 'réservé à la production des captures');
  const launched = await launchSterio();
  const { page } = launched;
  try {
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
      timeout: 120_000,
    });
    await fitStoreWindow(launched);
    await shot(page, '01-tableau-de-bord.png');

    await page.getByRole('link', { name: 'Dispositifs' }).click();
    await page.getByRole('button', { name: 'Nouveau dispositif' }).click();
    const deviceDialog = page.getByRole('dialog');
    await deviceDialog.getByLabel('Nom').fill('Turbine');
    await deviceDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Turbine', exact: true })).toBeVisible();
    await shot(page, '02-dispositifs.png');

    await page.getByRole('link', { name: 'Stérilisateurs' }).click();
    await page.getByRole('button', { name: 'Nouveau stérilisateur' }).click();
    const sterilizerDialog = page.getByRole('dialog');
    await sterilizerDialog.getByLabel('Nom').fill('Autoclave');
    await sterilizerDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Autoclave', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Opérateurs' }).click();
    await page.getByRole('button', { name: 'Nouvel opérateur' }).click();
    const operatorDialog = page.getByRole('dialog');
    await operatorDialog.getByLabel('Nom').fill('Dr Martin');
    await operatorDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Dr Martin', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Étiquettes' }).click();
    await expect(page.getByRole('heading', { name: 'Étiquettes' })).toBeVisible();
    await page.getByLabel('Opérateur').selectOption({ label: 'Dr Martin' });
    await page.getByLabel('Stérilisateur').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByRole('button', { name: 'Ajouter un Turbine' }).click();
    await shot(page, '03-etiquettes.png');
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByLabel('Je confirme que les 5 points ci-dessus sont respectés').check();
    await page.getByRole('button', { name: 'Valider le cycle' }).click();
    await expect(page.getByRole('button', { name: 'Imprimer les étiquettes' })).toBeVisible({
      timeout: 60_000,
    });
    await shot(page, '04-cycle.png');

    // Paramètres affiche le dossier de sauvegarde du test (/tmp).
    // La fiche montre à la place les dossiers de traçabilité, sans chemin de machine.
    await page.getByRole('link', { name: 'Dossiers traçabilité' }).click();
    await expect(page.getByRole('heading', { name: 'Dossiers traçabilité' })).toBeVisible();
    await shot(page, '05-dossiers.png');

    // Preuve de la page Aide. Ce n’est pas une image de la fiche Store.
    await page.getByRole('link', { name: 'Aide' }).click();
    await expect(page.getByRole('heading', { name: 'Aide', exact: true })).toBeVisible();
    const aideDir = path.join(repoRoot, 'e2e-results', 'aide');
    fs.mkdirSync(aideDir, { recursive: true });
    await page.screenshot({ path: path.join(aideDir, 'page-aide.png') });
  } finally {
    await closeSterio(launched.app);
  }
});
