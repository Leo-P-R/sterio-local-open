/**
 * Partie de la configuration electron-builder qui dépend du système.
 *
 * La fonction ne lance pas electron-builder et n’écrit rien : les tests
 * l’appellent sur n’importe quel poste. Linux et Windows, par défaut,
 * restent des dossiers. macOS produit un DMG universel signé ad hoc.
 * Le paquet appx n’est ajouté que si `options.appx` est vrai : les tests
 * de bout en bout Windows continuent de lancer le dossier.
 *
 * L’identité « - » est la signature macOS. `null` la désactiverait :
 * macOS déclarerait l’application endommagée, sans bouton pour l’ouvrir.
 */

/**
 * Identité du produit dans l’Espace partenaires.
 * Ces chaînes sont exactes, y compris la casse. Le Store les compare
 * au paquet. `productId` n’entre pas dans le manifeste : il sert à la
 * fiche et au lien direct.
 */
export const STORE_IDENTITY = {
  identityName: 'Strio.Strio',
  publisher: 'CN=633D9F4E-D651-4C47-8C75-2E678EE8382F',
  publisherDisplayName: 'Stério',
  displayName: 'Stério',
  applicationId: 'Sterio',
  language: 'fr-FR',
  productId: '9PLRT0QCHTWH',
};

/**
 * Fond des tuiles. Vert du logo (`desktop/packaging/icon.png`),
 * pour que les tuiles larges et l’icône n’aient pas de liseré.
 * L’accent de l’interface est `#10B77F`, un cran à côté.
 */
export const STORE_TILE_COLOR = '#11B77F';

/**
 * Version à quatre parties exigée par le Store, terminée par `.0`.
 * `0.9.1` devient `0.9.1.0`. Une quatrième partie autre que 0 est refusée :
 * le Store ne doit pas recevoir un numéro de build glissé par l’environnement.
 *
 * @param {string} version
 */
export function storePackageVersion(version) {
  if (typeof version !== 'string' || !/^\d+(\.\d+){0,3}$/.test(version)) {
    throw new Error(`Version Store invalide : ${version}`);
  }
  const parts = version.split('.');
  while (parts.length < 4) {
    parts.push('0');
  }
  if (parts[3] !== '0') {
    throw new Error(`La version Store doit se terminer par .0 : ${version}`);
  }
  return parts.join('.');
}

/**
 * Nom du fichier joint à la release : `Sterio-<version>-win-x64.appx`.
 * La version est celle du dépôt (`X.Y.Z`), pas la forme à quatre parties.
 *
 * @param {string} version
 */
export function appxArtifactName(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Le nom du paquet attend une version X.Y.Z : ${version}`);
  }
  return `Sterio-${version}-win-x64.appx`;
}

/**
 * Motif electron-builder. `${version}` et `${arch}` sont développés
 * au moment du paquet, pas ici.
 */
export function appxArtifactPattern() {
  return 'Sterio-${version}-win-${arch}.${ext}';
}

/**
 * Cible d’empaquetage pour le système demandé.
 *
 * @param {NodeJS.Platform | string} platform
 * @param {{ appx?: boolean }} [options]
 */
export function platformPackConfig(platform, options = {}) {
  if (platform === 'linux') {
    // Linux sert au développement. Pas de paquet à distribuer.
    return {
      linux: { target: ['dir'], category: 'Office' },
    };
  }

  if (platform === 'win32') {
    if (options.appx !== true) {
      // Dossier utilisé par les tests. Aucune cible appx, nsis ou msi.
      return {
        win: { target: ['dir'] },
      };
    }
    // Paquet du Microsoft Store. x64 seulement. Le Store signe :
    // pas de certificat, pas d’édition du .exe, pas de latest.yml.
    return {
      win: {
        target: [{ target: 'appx', arch: ['x64'] }],
        artifactName: appxArtifactPattern(),
        signAndEditExecutable: false,
        verifyUpdateCodeSignature: false,
      },
      appx: {
        identityName: STORE_IDENTITY.identityName,
        publisher: STORE_IDENTITY.publisher,
        publisherDisplayName: STORE_IDENTITY.publisherDisplayName,
        displayName: STORE_IDENTITY.displayName,
        applicationId: STORE_IDENTITY.applicationId,
        languages: [STORE_IDENTITY.language],
        setBuildNumber: false,
        showNameOnTiles: true,
        backgroundColor: STORE_TILE_COLOR,
        minVersion: '10.0.17763.0',
        maxVersionTested: '10.0.26100.0',
      },
    };
  }

  if (platform === 'darwin') {
    return {
      mac: {
        // Un seul DMG, les deux architectures. Pas de zip : il sert
        // à la mise à jour automatique, que l’application n’utilise pas.
        target: [{ target: 'dmg', arch: 'universal' }],
        identity: '-',
        // electron-builder 26 durcit par défaut : la condition est
        // `hardenedRuntime !== false`. Sans false explicite, la
        // signature ad hoc exige une entitlement de validation des
        // bibliothèques et l’application ne démarre pas.
        hardenedRuntime: false,
        // Ne pas demander à Gatekeeper d’évaluer la signature pendant
        // la construction : une signature ad hoc échouerait à cet examen.
        gatekeeperAssess: false,
        // Le champ existe (booléen). false coupe @electron/notarize :
        // pas de compte Apple, pas de notarisation.
        notarize: false,
        category: 'public.app-category.medical',
        // Nom vu dans le Finder. CFBundleName reste celui de productName
        // (Sterio) : Electron s’en sert pour trouver « Sterio Helper ».
        // Le remplacer par « Stério » fait échouer le lancement
        // (« Unable to find helper app »).
        extendInfo: {
          CFBundleDisplayName: 'Stério',
        },
      },
      dmg: {
        // Nom stable, sans numéro de version : le lien de téléchargement
        // ne change pas d’une publication à l’autre. ${ext} devient dmg.
        artifactName: 'Sterio-mac-universal.${ext}',
        // Nom du volume, stable et en ASCII.
        title: 'Sterio',
        // Signer le DMG exigerait un certificat Developer ID.
        // L’application à l’intérieur est signée ad hoc.
        sign: false,
        // Pas de latest-mac.yml : pas d’electron-updater.
        writeUpdateInfo: false,
      },
    };
  }

  const label = typeof platform === 'string' ? platform : typeof platform;
  throw new Error(`Système non pris en charge pour l’empaquetage : ${label}`);
}
