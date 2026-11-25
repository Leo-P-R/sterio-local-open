/**
 * Savoir si une URL reste sur la machine (R10).
 *
 * Le scénario de bout en bout refuse toute autre requête. Les pages
 * locales, les blobs du serveur et les outils de développement ne comptent
 * pas comme une sortie vers Internet. La seule exception est la lecture
 * de la release GitHub, et seulement sur macOS.
 */

import { isVersionCheckRequest } from '../../shared/src/update.js';

/** Hôte de bouclage, quel que soit le protocole. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

/**
 * `true` quand l’URL ne quitte pas l’ordinateur.
 * Une URL illisible est traitée comme sortante : le doute n’est pas un feu vert.
 */
export function isLocalRequestUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (
    url.protocol === 'file:' ||
    url.protocol === 'data:' ||
    url.protocol === 'devtools:' ||
    url.protocol === 'chrome-extension:' ||
    url.protocol === 'chrome:'
  ) {
    return true;
  }
  if (url.protocol === 'blob:') {
    try {
      return isLoopbackHost(new URL(url.origin).hostname);
    } catch {
      return false;
    }
  }
  return isLoopbackHost(url.hostname);
}

/**
 * `true` quand ce `fetch` doit être écrit dans `logs/reseau.log`.
 * L’URL exacte de la release, sur macOS, ne l’est pas. Toute autre URL
 * l’est, y compris pendant le contrôle de version.
 */
export function shouldAuditFetchUrl(url: string, platform: string): boolean {
  if (isLocalRequestUrl(url)) {
    return false;
  }
  return !isVersionCheckRequest(url, platform);
}

/**
 * `true` quand une connexion TCP doit être journalisée.
 * Pendant le fetch de version, undici ouvre une socket vers une adresse IP :
 * on ne peut pas la rattacher au nom `api.github.com`, donc on l’ignore.
 * Hors de ce compteur, une machine distante reste notée.
 */
export function shouldAuditTcpHost(host: string, versionCheckActive: boolean): boolean {
  if (isLoopbackHost(host)) {
    return false;
  }
  return !versionCheckActive;
}
