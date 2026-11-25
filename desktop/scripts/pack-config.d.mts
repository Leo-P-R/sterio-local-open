/**
 * Types de la configuration d’empaquetage.
 * Le module `.mjs` est celui qui s’exécute. Ce fichier permet au
 * contrôle TypeScript d’importer cette fonction depuis les tests.
 */

export interface LinuxPackConfig {
  linux: {
    target: string[];
    category: string;
  };
}

export interface WindowsPackConfig {
  win: {
    target: string[];
  };
}

export interface WindowsAppxPackConfig {
  win: {
    target: Array<{ target: string; arch: string[] }>;
    artifactName: string;
    signAndEditExecutable: boolean;
    verifyUpdateCodeSignature: boolean;
  };
  appx: {
    identityName: string;
    publisher: string;
    publisherDisplayName: string;
    displayName: string;
    applicationId: string;
    languages: string[];
    setBuildNumber: boolean;
    showNameOnTiles: boolean;
    backgroundColor: string;
    minVersion: string;
    maxVersionTested: string;
  };
}

export interface DarwinPackConfig {
  mac: {
    target: Array<{ target: string; arch?: string }>;
    identity: string;
    hardenedRuntime: boolean;
    gatekeeperAssess: boolean;
    notarize: boolean;
    category: string;
    extendInfo: {
      CFBundleDisplayName: string;
    };
  };
  dmg: {
    artifactName: string;
    title: string;
    sign: boolean;
    writeUpdateInfo: boolean;
  };
}

export interface PackOptions {
  appx?: boolean;
}

export const STORE_IDENTITY: {
  identityName: string;
  publisher: string;
  publisherDisplayName: string;
  displayName: string;
  applicationId: string;
  language: string;
  productId: string;
};

export const STORE_TILE_COLOR: string;

export function storePackageVersion(version: string): string;
export function appxArtifactName(version: string): string;
export function appxArtifactPattern(): string;

export function platformPackConfig(platform: 'linux', options?: PackOptions): LinuxPackConfig;
export function platformPackConfig(
  platform: 'win32',
  options: { appx: true },
): WindowsAppxPackConfig;
export function platformPackConfig(platform: 'win32', options?: PackOptions): WindowsPackConfig;
export function platformPackConfig(platform: 'darwin', options?: PackOptions): DarwinPackConfig;
export function platformPackConfig(platform: string, options?: PackOptions): never;
