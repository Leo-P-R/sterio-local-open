/**
 * Navigation de la fenêtre (R6, côté coquille).
 *
 * L’origine locale est la seule page de l’application. Un lien `https:`
 * part dans le navigateur du système. Tout le reste (fichiers, autres
 * protocoles, un autre hôte) est refusé. Pas de preload : la décision
 * est prise dans le process principal, sur `will-navigate`.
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
  return 'deny';
}
