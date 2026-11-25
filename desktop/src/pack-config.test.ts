/**
 * Contrat d’empaquetage, sans electron-builder.
 * La fonction est pure : ces tests tournent sur n’importe quel système.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  STORE_IDENTITY,
  STORE_TILE_COLOR,
  appxArtifactName,
  appxArtifactPattern,
  platformPackConfig,
  storePackageVersion,
} from '../scripts/pack-config.mjs';

describe('configuration d’empaquetage', () => {
  it('reste un dossier sur Linux, catégorie Office', () => {
    assert.deepEqual(platformPackConfig('linux'), {
      linux: { target: ['dir'], category: 'Office' },
    });
  });

  it('reste un dossier sur Windows, sans installeur', () => {
    const config = platformPackConfig('win32');
    assert.deepEqual(config.win.target, ['dir']);
    assert.deepEqual(config, { win: { target: ['dir'] } });
    const serialized = JSON.stringify(config);
    assert.equal(serialized.includes('appx'), false);
    assert.equal(serialized.includes('nsis'), false);
    assert.equal(serialized.includes('msi'), false);
  });

  it('produit un DMG universel signé ad hoc sur macOS', () => {
    const config = platformPackConfig('darwin');

    // « - » exactement. null désactiverait la signature.
    assert.equal(config.mac.identity, '-');
    assert.equal(typeof config.mac.identity, 'string');

    // false explicite : l’absence de la clé vaut true dans electron-builder 26.
    assert.equal(config.mac.hardenedRuntime, false);
    assert.equal(typeof config.mac.hardenedRuntime, 'boolean');

    assert.deepEqual(config.mac.target, [{ target: 'dmg', arch: 'universal' }]);
    assert.equal(config.dmg.artifactName, 'Sterio-mac-universal.${ext}');

    assert.deepEqual(config, {
      mac: {
        target: [{ target: 'dmg', arch: 'universal' }],
        identity: '-',
        hardenedRuntime: false,
        gatekeeperAssess: false,
        notarize: false,
        category: 'public.app-category.medical',
        extendInfo: {
          CFBundleDisplayName: 'Stério',
        },
      },
      dmg: {
        artifactName: 'Sterio-mac-universal.${ext}',
        title: 'Sterio',
        sign: false,
        writeUpdateInfo: false,
      },
    });

    // Le fichier JSON lu par electron-builder doit garder ces false.
    const stored = JSON.parse(JSON.stringify(config)) as typeof config;
    assert.equal(stored.mac.identity, '-');
    assert.equal(stored.mac.hardenedRuntime, false);
    assert.equal(stored.mac.gatekeeperAssess, false);
    assert.equal(stored.mac.notarize, false);
    assert.equal(stored.dmg.sign, false);
    assert.equal(stored.dmg.writeUpdateInfo, false);
    assert.equal(stored.dmg.artifactName, 'Sterio-mac-universal.${ext}');
    assert.equal(stored.mac.target[0]?.target, 'dmg');
    assert.equal(stored.mac.target[0]?.arch, 'universal');
  });

  it('ne change pas le DMG macOS quand on demande un appx', () => {
    assert.deepEqual(platformPackConfig('darwin', { appx: true }), platformPackConfig('darwin'));
    assert.deepEqual(platformPackConfig('linux', { appx: true }), platformPackConfig('linux'));
  });

  it('refuse un système inconnu', () => {
    assert.throws(() => platformPackConfig('freebsd'), /non pris en charge/);
  });
});

describe('paquet Microsoft Store', () => {
  it('garde les chaînes d’identité telles que Léo les a copiées', () => {
    assert.equal(STORE_IDENTITY.identityName, 'Strio.Strio');
    assert.equal(STORE_IDENTITY.publisher, 'CN=633D9F4E-D651-4C47-8C75-2E678EE8382F');
    assert.equal(STORE_IDENTITY.publisherDisplayName, 'Stério');
    assert.equal(STORE_IDENTITY.displayName, 'Stério');
    assert.equal(STORE_IDENTITY.applicationId, 'Sterio');
    assert.equal(STORE_IDENTITY.language, 'fr-FR');
    assert.equal(STORE_IDENTITY.productId, '9PLRT0QCHTWH');
  });

  it('termine la version Store par .0', () => {
    assert.equal(storePackageVersion('0.9.1'), '0.9.1.0');
    assert.equal(storePackageVersion('1.0.0'), '1.0.0.0');
    assert.equal(storePackageVersion('1.0.0.0'), '1.0.0.0');
    assert.throws(() => storePackageVersion('1.0.0.1'), /\.0/);
    assert.throws(() => storePackageVersion('1.0.0-beta'), /invalide/);
  });

  it('nomme le fichier Sterio-<version>-win-x64.appx', () => {
    assert.equal(appxArtifactName('0.9.1'), 'Sterio-0.9.1-win-x64.appx');
    assert.equal(appxArtifactPattern(), 'Sterio-${version}-win-${arch}.${ext}');
    assert.throws(() => appxArtifactName('0.9.1.0'), /X\.Y\.Z/);
  });

  it('cible appx x64, sans installeur ni signature', () => {
    const config = platformPackConfig('win32', { appx: true });
    assert.deepEqual(config.win.target, [{ target: 'appx', arch: ['x64'] }]);
    assert.equal(config.win.artifactName, 'Sterio-${version}-win-${arch}.${ext}');
    assert.equal(config.win.signAndEditExecutable, false);
    assert.equal(config.win.verifyUpdateCodeSignature, false);
    assert.equal(config.appx.identityName, 'Strio.Strio');
    assert.equal(config.appx.publisher, 'CN=633D9F4E-D651-4C47-8C75-2E678EE8382F');
    assert.equal(config.appx.publisherDisplayName, 'Stério');
    assert.equal(config.appx.displayName, 'Stério');
    assert.equal(config.appx.applicationId, 'Sterio');
    assert.deepEqual(config.appx.languages, ['fr-FR']);
    assert.equal(config.appx.setBuildNumber, false);
    assert.equal(config.appx.showNameOnTiles, true);
    assert.equal(config.appx.backgroundColor, STORE_TILE_COLOR);
    assert.equal(config.appx.minVersion, '10.0.17763.0');

    const serialized = JSON.stringify(config);
    assert.equal(serialized.includes('nsis'), false);
    assert.equal(serialized.includes('msi'), false);
    assert.equal(serialized.includes('squirrel'), false);
    assert.equal(serialized.includes('electron-updater'), false);
  });
});
