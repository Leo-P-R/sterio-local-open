/**
 * Navigation de la fenêtre (R6, côté coquille).
 *
 * L’origine locale est la seule page de l’application. Un lien `https:`
 * part dans le navigateur du système. Le seul `mailto:` accepté ouvre
 * le logiciel de messagerie vers bonjour@sterio.cloud. Tout le reste
 * (fichiers, autres protocoles, un autre hôte, un autre destinataire)
 * est refusé. Pas de preload : la décision est prise dans le process
 * principal, sur `will-navigate`.
 */

export type NavigationDecision = 'allow' | 'external' | 'deny';

/**
 * Classe une URL demandée par la page.
 * `allowedOrigin` est celle du serveur local (`http://127.0.0.1:<port>`).
 */
export function classifyNavigation(rawUrl: string, allowedOrigin: string): NavigationDecision {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return 'deny';
  }
  // Un blob créé par la page porte l’origine du serveur (téléchargement).
  if (url.origin === allowedOrigin) {
    return 'allow';
  }
  if (url.protocol === 'https:') {
    return 'external';
  }
  if (isSupportMailto(url)) {
    return 'external';
  }
  return 'deny';
}

/** Seule adresse mailto ouverte dans le logiciel de messagerie. */
const SUPPORT_EMAIL = 'bonjour@sterio.cloud';

/**
 * Vrai pour `mailto:bonjour@sterio.cloud`, avec ou sans sujet.
 * Une autre adresse, ou plusieurs destinataires, reste refusée.
 */
function isSupportMailto(url: URL): boolean {
  if (url.protocol !== 'mailto:') {
    return false;
  }
  let raw: string;
  try {
    raw = decodeURIComponent(url.href.slice('mailto:'.length));
  } catch {
    return false;
  }
  const address = (raw.split('?')[0] ?? '').trim().toLowerCase();
  if (address === '' || address.includes(',') || address.includes(' ')) {
    return false;
  }
  const query = raw.split('?')[1] ?? '';
  const forbidden = ['cc', 'bcc', 'to'];
  for (const part of query.split('&')) {
    const name = (part.split('=')[0] ?? '').trim().toLowerCase();
    if (forbidden.includes(name)) {
      return false;
    }
  }
  return address === SUPPORT_EMAIL;
}
