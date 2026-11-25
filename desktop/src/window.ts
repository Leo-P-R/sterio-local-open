/**
 * Fenêtre unique de Stério.
 *
 * Sandbox, pas d’intégration Node, pas de preload (R2). Le fond reprend
 * le fond de l’interface pour qu’aucun blanc n’apparaisse au chargement.
 * La navigation et les nouvelles fenêtres sont verrouillées ici.
 */

import { BrowserWindow, shell, type BrowserWindowConstructorOptions } from 'electron';

import { classifyNavigation } from './navigation.js';
import { MIN_WINDOW } from './window-bounds.js';
import { MAIN_WINDOW_WEB_PREFERENCES, WINDOW_BACKGROUND } from './window-preferences.js';

export { MAIN_WINDOW_WEB_PREFERENCES, WINDOW_BACKGROUND };

export interface ShellWindowOptions {
  bounds: { x: number; y: number; width: number; height: number };
  iconPath?: string;
  /** Dossier ouvert par le lien `sterio://journaux` de l’écran d’erreur. */
  logsDirectory: string;
}

export interface ShellWindow {
  window: BrowserWindow;
  /**
   * Passe en mode application : seule l’origine locale est navigable,
   * les liens https partent dans le navigateur du système.
   */
  lockToOrigin(origin: string): void;
  /** Écran d’erreur : seul le lien vers les journaux est accepté. */
  lockToErrorPage(): void;
}

/**
 * Crée la fenêtre, encore cachée. L’appelant charge une page puis l’affiche
 * sur `ready-to-show`, pour ne pas montrer un cadre vide.
 */
export function createShellWindow(options: ShellWindowOptions): ShellWindow {
  const constructorOptions: BrowserWindowConstructorOptions = {
    x: options.bounds.x,
    y: options.bounds.y,
    width: options.bounds.width,
    height: options.bounds.height,
    minWidth: MIN_WINDOW.width,
    minHeight: MIN_WINDOW.height,
    show: false,
    title: 'Stério',
    backgroundColor: WINDOW_BACKGROUND,
    autoHideMenuBar: false,
    webPreferences: { ...MAIN_WINDOW_WEB_PREFERENCES },
  };
  if (options.iconPath) {
    constructorOptions.icon = options.iconPath;
  }

  const window = new BrowserWindow(constructorOptions);
  let mode: 'error' | 'app' = 'error';
  let allowedOrigin = '';

  const contents = window.webContents;

  contents.setWindowOpenHandler(({ url }) => {
    if (mode === 'app') {
      const decision = classifyNavigation(url, allowedOrigin);
      if (decision === 'external') {
        void shell.openExternal(url);
      }
    }
    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    if (mode === 'error') {
      event.preventDefault();
      if (url.startsWith('sterio://journaux')) {
        void shell.openPath(options.logsDirectory);
      }
      return;
    }
    const decision = classifyNavigation(url, allowedOrigin);
    if (decision === 'allow') {
      return;
    }
    event.preventDefault();
    if (decision === 'external') {
      void shell.openExternal(url);
    }
  });

  contents.on('will-redirect', (event, url) => {
    if (mode === 'error') {
      event.preventDefault();
      return;
    }
    const decision = classifyNavigation(url, allowedOrigin);
    if (decision === 'allow') {
      return;
    }
    event.preventDefault();
    if (decision === 'external') {
      void shell.openExternal(url);
    }
  });

  window.once('ready-to-show', () => {
    window.show();
  });

  return {
    window,
    lockToOrigin(origin: string) {
      allowedOrigin = origin;
      mode = 'app';
    },
    lockToErrorPage() {
      mode = 'error';
    },
  };
}
