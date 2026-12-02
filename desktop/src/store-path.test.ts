/**
 * Traduction du dossier de données pour l’Explorateur, sous le Store.
 * Pas d’Electron : les chemins sont des chaînes.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isWindowsStoreApp,
  packageFamilyNameFromInstallPath,
  pathForExplorer,
  type StoreFolderContext,
} from './store-path.js';

const execPath =
  'C:\\Program Files\\WindowsApps\\Strio.Strio_0.9.2.0_x64__n2wn62cxsvy6t\\app\\Sterio.exe';

const store: StoreFolderContext = {
  windowsStore: true,
  roamingAppData: 'C:\\Users\\Cabinet\\AppData\\Roaming',
  localAppData: 'C:\\Users\\Cabinet\\AppData\\Local',
  execPath,
};

describe('famille du paquet Store', () => {
  it('lit le nom et l’identifiant éditeur dans le dossier WindowsApps', () => {
    assert.equal(
      packageFamilyNameFromInstallPath(execPath),
      'Strio.Strio_n2wn62cxsvy6t',
    );
    assert.equal(
      packageFamilyNameFromInstallPath(
        'C:/Program Files/WindowsApps/Strio.Strio_0.9.2.0_x64__n2wn62cxsvy6t/app/Sterio.exe',
      ),
      'Strio.Strio_n2wn62cxsvy6t',
    );
  });

  it('ignore un exécutable qui n’est pas installé par le Store', () => {
    assert.equal(
      packageFamilyNameFromInstallPath('C:\\sterio\\release\\win-unpacked\\Sterio.exe'),
      null,
    );
    assert.equal(isWindowsStoreApp({
      platform: 'win32',
      windowsStore: false,
      execPath: 'C:\\sterio\\release\\win-unpacked\\Sterio.exe',
    }), false);
    assert.equal(isWindowsStoreApp({
      platform: 'darwin',
      windowsStore: true,
      execPath,
    }), false);
  });
});

describe('chemin visible dans l’Explorateur', () => {
  it('pointe les données du paquet, y compris avec un accent dans le nom du compte', () => {
    assert.equal(
      pathForExplorer('C:\\Users\\Cabinet\\AppData\\Roaming\\Sterio\\sterio-data', store),
      'C:\\Users\\Cabinet\\AppData\\Local\\Packages\\Strio.Strio_n2wn62cxsvy6t\\LocalCache\\Roaming\\Sterio\\sterio-data',
    );
    assert.equal(
      pathForExplorer('C:\\Users\\Cabinet\\AppData\\Roaming\\Sterio\\sterio-data\\logs', store),
      'C:\\Users\\Cabinet\\AppData\\Local\\Packages\\Strio.Strio_n2wn62cxsvy6t\\LocalCache\\Roaming\\Sterio\\sterio-data\\logs',
    );
  });

  it('traduit un PDF d’impression vers le cache réel du paquet', () => {
    const cabinet: StoreFolderContext = {
      windowsStore: true,
      roamingAppData: 'C:\\Users\\Cabinet\\AppData\\Roaming',
      localAppData: 'C:\\Users\\Cabinet\\AppData\\Local',
      execPath,
    };
    assert.equal(
      pathForExplorer(
        'C:\\Users\\Cabinet\\AppData\\Roaming\\Sterio\\sterio-data\\impressions\\etiquettes.pdf',
        cabinet,
      ),
      'C:\\Users\\Cabinet\\AppData\\Local\\Packages\\Strio.Strio_n2wn62cxsvy6t\\LocalCache\\Roaming\\Sterio\\sterio-data\\impressions\\etiquettes.pdf',
    );
  });

  it('laisse Documents et les dossiers de test à leur place', () => {
    assert.equal(
      pathForExplorer('C:\\Users\\Cabinet\\Documents\\Sterio\\Sauvegardes', store),
      'C:\\Users\\Cabinet\\Documents\\Sterio\\Sauvegardes',
    );
    const unpacked: StoreFolderContext = { ...store, windowsStore: false, execPath: 'C:\\sterio\\Sterio.exe' };
    assert.equal(
      pathForExplorer('C:\\Users\\Cabinet\\AppData\\Roaming\\Sterio\\sterio-data', unpacked),
      'C:\\Users\\Cabinet\\AppData\\Roaming\\Sterio\\sterio-data',
    );
  });
});
