/**
 * Affiche l’identité Store et le nom du paquet, en JSON sur une ligne.
 *
 * Le test d’installation Windows s’en sert pour comparer le manifeste
 * aux valeurs du dépôt, sans les recopier dans le script PowerShell.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STORE_IDENTITY, appxArtifactName, storePackageVersion } from './pack-config.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const version = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version;

process.stdout.write(
  `${JSON.stringify({
    identityName: STORE_IDENTITY.identityName,
    publisher: STORE_IDENTITY.publisher,
    publisherDisplayName: STORE_IDENTITY.publisherDisplayName,
    displayName: STORE_IDENTITY.displayName,
    applicationId: STORE_IDENTITY.applicationId,
    language: STORE_IDENTITY.language,
    productId: STORE_IDENTITY.productId,
    version,
    storeVersion: storePackageVersion(version),
    fileName: appxArtifactName(version),
  })}\n`,
);
