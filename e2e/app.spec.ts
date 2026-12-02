/**
 * Scénarios de bout en bout sur l’application empaquetée (DoD L2).
 *
 * Un dossier de données temporaire par scénario. Les captures servent
 * aussi de preuve visuelle pour la fiche Store, plus tard.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import {
  closeSterio,
  killProcessTree,
  launchSterio,
  readNetworkLog,
  removeLaunchDir,
  repoRoot,
  spawnSecondInstance,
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

function listPdfs(directory: string): string[] {
  try {
    return fs.readdirSync(directory).filter((file) => file.toLowerCase().endsWith('.pdf'));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

/** Attend un PDF complet. Un dossier encore absent compte comme vide. */
async function waitForPdf(directory: string, already?: ReadonlySet<string>): Promise<Buffer> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const name = listPdfs(directory).find((file) => !already?.has(file));
    if (name) {
      const bytes = fs.readFileSync(path.join(directory, name));
      if (bytes.subarray(0, 4).toString('utf8') === '%PDF') {
        return bytes;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Aucun PDF dans ${directory}.`);
}

test('parcours cabinet, relance, réseau et menu', async () => {
  const started = Date.now();
  const launched = await launchSterio();
  const { app, page } = launched;

  try {
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
      timeout: 120_000,
    });
    const coldStartMs = Date.now() - started;
    fs.mkdirSync(path.join(repoRoot, 'e2e-results'), { recursive: true });
    fs.writeFileSync(
      path.join(repoRoot, 'e2e-results', 'cold-start.json'),
      `${JSON.stringify(
        {
          platform: process.platform,
          arch: process.arch,
          coldStartMs,
          windowMs: launched.windowMs,
        },
        null,
        2,
      )}\n`,
    );
    console.log(`[sterio-e2e] démarrage à froid ${coldStartMs} ms (${process.platform}/${process.arch})`);

    const preferences = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const prefs = win?.webContents.getLastWebPreferences();
      return {
        sandbox: prefs?.sandbox ?? null,
        nodeIntegration: prefs?.nodeIntegration ?? null,
        contextIsolation: prefs?.contextIsolation ?? null,
        preload: prefs?.preload ?? null,
      };
    });
    expect(preferences.sandbox).toBe(true);
    expect(preferences.nodeIntegration).toBe(false);
    expect(preferences.contextIsolation).toBe(true);
    expect(preferences.preload).toBeFalsy();

    const menuLabels = await app.evaluate(async ({ Menu }) => {
      const labels: string[] = [];
    const walk = (
      items: ReadonlyArray<{ label: string; submenu?: { items: ReadonlyArray<{ label: string }> } }> | undefined,
    ): void => {
      for (const item of items ?? []) {
        if (item.label) {
          labels.push(item.label);
        }
        walk(item.submenu?.items);
      }
    };
    walk(Menu.getApplicationMenu()?.items);
      return labels;
    });
    expect(menuLabels).toContain('Édition');
    expect(menuLabels).toContain('Copier');
    expect(menuLabels).toContain('Coller');
    expect(menuLabels).toContain('Aide');
    expect(menuLabels).toContain('Aide de Stério');
    expect(menuLabels).toContain('Ouvrir le dossier des données');
    expect(menuLabels).toContain('Ouvrir les journaux');
    expect(menuLabels).toContain('À propos de Stério');

    await shot(page, '01-tableau-de-bord.png');

    await page.getByRole('link', { name: 'Dispositifs' }).click();
    await page.getByRole('button', { name: 'Nouveau dispositif' }).click();
    const deviceDialog = page.getByRole('dialog');
    await deviceDialog.getByLabel('Nom').fill('Turbine test');
    await deviceDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Turbine test', exact: true })).toBeVisible();
    await shot(page, '02-dispositifs.png');

    await page.getByRole('link', { name: 'Stérilisateurs' }).click();
    await page.getByRole('button', { name: 'Nouveau stérilisateur' }).click();
    const sterilizerDialog = page.getByRole('dialog');
    await sterilizerDialog.getByLabel('Nom').fill('Autoclave test');
    await sterilizerDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Autoclave test', exact: true })).toBeVisible();
    await shot(page, '03-sterilisateurs.png');

    await page.getByRole('link', { name: 'Opérateurs' }).click();
    await page.getByRole('button', { name: 'Nouvel opérateur' }).click();
    const operatorDialog = page.getByRole('dialog');
    await operatorDialog.getByLabel('Nom').fill('Dr Test');
    await operatorDialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('cell', { name: 'Dr Test', exact: true })).toBeVisible();
    await shot(page, '04-operateurs.png');

    await page.getByRole('link', { name: 'Étiquettes' }).click();
    await expect(page.getByRole('heading', { name: 'Étiquettes' })).toBeVisible();
    await page.getByLabel('Opérateur').selectOption({ label: 'Dr Test' });
    await page.getByLabel('Stérilisateur').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByRole('button', { name: 'Ajouter un Turbine test' }).click();
    await shot(page, '05-etiquettes.png');
    await page.getByRole('button', { name: 'Continuer' }).click();
    await page.getByLabel('Je confirme que les 5 points ci-dessus sont respectés').check();
    await page.getByRole('button', { name: 'Valider le cycle' }).click();

    await expect(page.getByRole('button', { name: 'Imprimer les étiquettes' })).toBeVisible({
      timeout: 60_000,
    });
    const impressionsDir = path.join(launched.dataDir, 'impressions');
    let labelsPdf: Buffer;
    try {
      labelsPdf = await waitForPdf(impressionsDir);
    } catch {
      await page.getByRole('button', { name: 'Imprimer les étiquettes' }).click();
      labelsPdf = await waitForPdf(impressionsDir);
    }
    expect(labelsPdf.subarray(0, 4).toString('utf8')).toBe('%PDF');
    await shot(page, '06-cycle.png');

    const reportsBefore = new Set(listPdfs(launched.downloadDir));
    await page.getByRole('button', { name: 'Enregistrer le rapport' }).click();
    const reportPdf = await waitForPdf(launched.downloadDir, reportsBefore);
    expect(reportPdf.subarray(0, 4).toString('utf8')).toBe('%PDF');

    await page.getByRole('link', { name: 'Dossiers traçabilité' }).click();
    await expect(page.getByRole('heading', { name: 'Dossiers traçabilité' })).toBeVisible();
    await shot(page, '08-dossiers.png');

    await page.getByRole('link', { name: 'Paramètres' }).click();
    await expect(page.getByRole('heading', { name: 'À propos' })).toBeVisible();
    await expect(page.getByText('AGPL-3.0', { exact: false })).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'https://github.com/Leo-P-R/sterio-local-open' }),
    ).toBeVisible();
    await shot(page, '07-parametres-a-propos.png');

    assertQuietNetwork(launched);
    await closeSterio(app);

    const again = await launchSterio({
      dataDir: launched.dataDir,
      downloadDir: launched.downloadDir,
    });
    try {
      await expect(again.page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
        timeout: 120_000,
      });
      await expect(again.page.getByRole('cell', { name: 'Autoclave test', exact: true })).toBeVisible();
      await expect(again.page.getByRole('cell', { name: 'Dr Test', exact: true })).toBeVisible();
      assertQuietNetwork(again);
    } finally {
      await closeSterio(again.app);
    }
  } finally {
    await closeSterio(app);
    await removeLaunchDir(launched.dataDir);
  }
});

test('un second lancement ne crée pas de seconde fenêtre', async () => {
  const launched = await launchSterio();
  try {
    await expect(launched.page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
      timeout: 120_000,
    });
    const child = spawnSecondInstance(launched.dataDir);
    let output = '';
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-2000);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    const deadline = Date.now() + 20_000;
    while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (child.exitCode === null && child.signalCode === null) {
      if (child.pid !== undefined) {
        killProcessTree(child.pid);
      } else {
        child.kill('SIGKILL');
      }
      throw new Error(`Le second processus ne s’est pas arrêté.\n${output}`);
    }
    expect(child.exitCode, output).toBe(0);
    expect(launched.app.windows().length).toBe(1);
    await expect(launched.page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
  } finally {
    await closeSterio(launched.app);
    await removeLaunchDir(launched.dataDir);
  }
});

test('un arrêt brutal puis une relance retrouve les données', async () => {
  const launched = await launchSterio();
  try {
    await expect(launched.page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
      timeout: 120_000,
    });
    await launched.page.getByRole('link', { name: 'Dispositifs' }).click();
    await launched.page.getByRole('button', { name: 'Nouveau dispositif' }).click();
    const dialog = launched.page.getByRole('dialog');
    await dialog.getByLabel('Nom').fill('Sonde test');
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(launched.page.getByRole('cell', { name: 'Sonde test', exact: true })).toBeVisible();

    const child = launched.app.process();
    const exited = new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
    });
    if (child.pid !== undefined) {
      killProcessTree(child.pid);
    } else {
      child.kill('SIGKILL');
    }
    await exited;

    const again = await launchSterio({
      dataDir: launched.dataDir,
      downloadDir: launched.downloadDir,
    });
    try {
      await expect(again.page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
        timeout: 120_000,
      });
      await expect(again.page.getByText('ne peut pas démarrer')).toHaveCount(0);
      await again.page.getByRole('link', { name: 'Dispositifs' }).click();
      await expect(again.page.getByRole('cell', { name: 'Sonde test', exact: true })).toBeVisible();
      assertQuietNetwork(again);
    } finally {
      await closeSterio(again.app);
    }
  } finally {
    await closeSterio(launched.app);
    await removeLaunchDir(launched.dataDir);
  }
});

test('une base d’une autre version de PGlite affiche l’erreur, pas une fenêtre blanche', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-e2e-'));
  const dataDir = path.join(root, 'data');
  const downloadDir = path.join(root, 'telechargements');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'VERSION.json'),
    `${JSON.stringify({ pglite: '9.9.9', app: '0.0.0' }, null, 2)}\n`,
  );

  const launched = await launchSterio({ dataDir, downloadDir });
  try {
    await expect(launched.page.getByRole('heading', { name: 'Stério ne peut pas démarrer' })).toBeVisible({
      timeout: 120_000,
    });
    await expect(launched.page.getByText('PGlite 9.9.9')).toBeVisible();
    await expect(launched.page.getByRole('link', { name: 'Ouvrir le dossier des journaux' })).toBeVisible();
    await shot(launched.page, '09-erreur-version.png');
    assertQuietNetwork(launched);
  } finally {
    await closeSterio(launched.app);
    await removeLaunchDir(launched.dataDir);
  }
});

test('l’aide s’ouvre depuis la barre, se filtre, et le menu Aide de Stério charge la page', async () => {
  const launched = await launchSterio();
  const { page, app } = launched;
  try {
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
      timeout: 120_000,
    });

    await page.getByRole('link', { name: 'Aide' }).click();
    await expect(page.getByRole('heading', { name: 'Aide', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Premiers pas' })).toBeVisible();
    await shot(page, '10-aide.png');

    await page.getByLabel('Rechercher').fill('sterilisateur');
    await expect(page.getByText('Le numéro de cycle proposé ne correspond pas')).toBeVisible();
    await expect(page.getByText('La douchette écrit de mauvais caractères')).toHaveCount(0);
    await shot(page, '11-aide-recherche.png');

    await page.getByLabel('Rechercher').fill('douchette');
    await page.getByText('La douchette écrit de mauvais caractères dans le logiciel patient.').click();
    await expect(page.getByText('AZERTY ou QWERTY')).toBeVisible();
    await shot(page, '12-aide-question.png');

    await page.getByLabel('Rechercher').fill('zzaucunresultat');
    await expect(page.getByText('Aucun résultat.')).toBeVisible();

    await page.getByLabel('Rechercher').fill('');
    await expect(page.getByRole('link', { name: 'Écrire un message' })).toHaveAttribute(
      'href',
      'mailto:bonjour@sterio.cloud',
    );

    await page.getByRole('link', { name: 'Tableau de bord' }).click();
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
    await app.evaluate(({ Menu }) => {
      const help = Menu.getApplicationMenu()?.items.find((item) => item.label === 'Aide');
      const entry = help?.submenu?.items.find((item) => item.label === 'Aide de Stério');
      if (!entry) {
        throw new Error('Entrée de menu absente.');
      }
      entry.click();
    });
    await expect(page.getByRole('heading', { name: 'Aide', exact: true })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole('button', { name: 'Ouvrir le menu de navigation' }).click();
    await expect(page.getByRole('link', { name: 'Aide' })).toBeVisible();
    await shot(page, '13-aide-tiroir.png');

    assertQuietNetwork(launched);
  } finally {
    await closeSterio(app);
    await removeLaunchDir(launched.dataDir);
  }
});
