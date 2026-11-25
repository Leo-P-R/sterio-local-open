/**
 * Comparaison de versions publiées (jalon L4).
 *
 * Aucune entrée-sortie : le client, les tests et la coquille partagent
 * les mêmes règles. La lecture de l’API GitHub reste dans `desktop/`.
 *
 * On ne suit pas toute la précédence SemVer. Deux préversions au même
 * numéro ne sont pas ordonnées : l’application ne propose alors pas
 * de mise à jour. Un tag illisible n’est jamais « plus récent ».
 */

/**
 * Release GitHub lue sur macOS, et nulle part ailleurs.
 * Depuis la 1.0.0, c’est le dépôt public dont le DMG est téléchargé.
 * Les applications 0.9.x déjà installées lisent encore l’ancien dépôt.
 */
export const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/Leo-P-R/sterio-local-open/releases/latest';

/** Page ouverte par le bandeau. L’application ne télécharge pas le DMG. */
export const DOWNLOAD_PAGE_URL = 'https://sterio.cloud/telechargement';

/** Délai entre deux contrôles automatiques. Un clic dans À propos n’attend pas. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * `vX.Y.Z`, avec préversion et métadonnées de build facultatives.
 * Le `v` initial est accepté pour les tags GitHub comme pour `package.json`.
 */
const RELEASE_VERSION =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

interface ParsedRelease {
  major: number;
  minor: number;
  patch: number;
  /** Présent pour `1.2.3-beta`, absent pour une version stable. */
  pre: string | null;
}

function parseRelease(version: string): ParsedRelease | null {
  const match = RELEASE_VERSION.exec(version.trim());
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ?? null,
  };
}

/**
 * `true` quand le tag publié est une mise à jour par rapport à la version
 * en cours d’exécution.
 *
 * Les trois numéros sont comparés comme des entiers (`0.10.0` est plus
 * récent que `0.9.0`). À numéros égaux, une version stable est plus récente
 * qu’une préversion. Deux préversions, la même version, ou un tag illisible
 * ne sont pas une mise à jour.
 */
export function isNewerRelease(current: string, publishedTag: string): boolean {
  const installed = parseRelease(current);
  const published = parseRelease(publishedTag);
  if (!installed || !published) {
    return false;
  }
  if (published.major !== installed.major) {
    return published.major > installed.major;
  }
  if (published.minor !== installed.minor) {
    return published.minor > installed.minor;
  }
  if (published.patch !== installed.patch) {
    return published.patch > installed.patch;
  }
  if (installed.pre !== null && published.pre === null) {
    return true;
  }
  return false;
}

/**
 * Retire le `v` initial pour l’affichage.
 * `v1.2.3` et `1.2.3` donnent le même texte dans le bandeau.
 */
export function versionWithoutPrefix(version: string): string {
  const trimmed = version.trim();
  return trimmed.startsWith('v') ? trimmed.slice(1) : trimmed;
}

/** Texte exact du bandeau. `version` est déjà sans préfixe `v`. */
export function updateBannerLabel(version: string): string {
  return `Version ${version} disponible`;
}

/**
 * `true` s’il faut relire GitHub.
 * Un horodatage absent ou illisible compte comme « jamais vérifié ».
 * Le délai est inclus : à 24 heures pile, on revérifie.
 */
export function shouldRunScheduledCheck(
  checkedAtIso: string | null,
  nowMs: number,
): boolean {
  if (checkedAtIso === null || checkedAtIso.trim() === '') {
    return true;
  }
  const checkedAtMs = Date.parse(checkedAtIso);
  if (Number.isNaN(checkedAtMs)) {
    return true;
  }
  return nowMs - checkedAtMs >= UPDATE_CHECK_INTERVAL_MS;
}

/**
 * Seule sortie réseau autorisée (R10) : cette URL, et seulement sur macOS.
 * Toute autre combinaison doit rester visible dans `logs/reseau.log`.
 */
export function isVersionCheckRequest(url: string, platform: string): boolean {
  return platform === 'darwin' && url === GITHUB_LATEST_RELEASE_URL;
}

/**
 * État du pont quand le poste ne vérifie pas les versions
 * (Linux, Windows, navigateur de développement).
 */
export function unsupportedUpdateStatus(): {
  supported: false;
  availableVersion: null;
  downloadPageUrl: string;
  state: 'unsupported';
} {
  return {
    supported: false,
    availableVersion: null,
    downloadPageUrl: DOWNLOAD_PAGE_URL,
    state: 'unsupported',
  };
}
