/**
 * Réglages du contenu web de la fenêtre (R2).
 *
 * Sandbox, pas d’intégration Node, pas de preload. Ce module n’importe
 * pas Electron : les tests peuvent vérifier la politique sans lancer l’app.
 */

/**
 * Préférences passées à `BrowserWindow`. L’absence de `preload` est voulue :
 * l’interface parle au poste par HTTP, pas par IPC.
 */
export const MAIN_WINDOW_WEB_PREFERENCES = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
} as const;

/** Fond de page, identique au jeton `colors.background` du client. */
export const WINDOW_BACKGROUND = '#F9F9F6';
