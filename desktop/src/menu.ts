/**
 * Menu de l’application, en français.
 *
 * Le menu Édition est présent sur tous les systèmes. Sur macOS, sans les
 * rôles couper / copier / coller, ces raccourcis ne fonctionnent pas dans
 * les champs. L’aide ouvre les dossiers du poste et la section À propos.
 */

import type { MenuItemConstructorOptions } from 'electron';

export interface MenuActions {
  /** Affiche la page Aide. */
  showHelp: () => void;
  /** Affiche Paramètres → À propos. */
  showAbout: () => void;
  /** Ouvre le dossier des données dans le gestionnaire de fichiers. */
  openDataDir: () => void;
  /** Ouvre le dossier des journaux. */
  openLogsDir: () => void;
  /** Plateforme Electron (`darwin`, `win32`, `linux`). */
  platform: NodeJS.Platform;
}

/** Construit le modèle de menu. Les rôles gardent leurs raccourcis. */
export function buildMenuTemplate(actions: MenuActions): MenuItemConstructorOptions[] {
  const editMenu: MenuItemConstructorOptions = {
    label: 'Édition',
    submenu: [
      { role: 'undo', label: 'Annuler' },
      { role: 'redo', label: 'Rétablir' },
      { type: 'separator' },
      { role: 'cut', label: 'Couper' },
      { role: 'copy', label: 'Copier' },
      { role: 'paste', label: 'Coller' },
      { role: 'selectAll', label: 'Tout sélectionner' },
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: 'Affichage',
    submenu: [
      { role: 'reload', label: 'Recharger' },
      { type: 'separator' },
      { role: 'resetZoom', label: 'Taille réelle' },
      { role: 'zoomIn', label: 'Zoom avant' },
      { role: 'zoomOut', label: 'Zoom arrière' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: 'Plein écran' },
    ],
  };

  const helpMenu: MenuItemConstructorOptions = {
    label: 'Aide',
    submenu: [
      { label: 'Aide de Stério', accelerator: 'F1', click: actions.showHelp },
      { type: 'separator' },
      { label: 'Ouvrir le dossier des données', click: actions.openDataDir },
      { label: 'Ouvrir les journaux', click: actions.openLogsDir },
      { type: 'separator' },
      { label: 'À propos de Stério', click: actions.showAbout },
    ],
  };

  const template: MenuItemConstructorOptions[] = [];

  if (actions.platform === 'darwin') {
    template.push({
      label: 'Stério',
      submenu: [
        { label: 'À propos de Stério', click: actions.showAbout },
        { type: 'separator' },
        { role: 'hide', label: 'Masquer Stério' },
        { role: 'hideOthers', label: 'Masquer les autres' },
        { role: 'unhide', label: 'Tout afficher' },
        { type: 'separator' },
        { role: 'quit', label: 'Quitter Stério' },
      ],
    });
  }

  if (actions.platform !== 'darwin') {
    template.push({
      label: 'Fichier',
      submenu: [{ role: 'quit', label: 'Quitter' }],
    });
  }

  template.push(editMenu, viewMenu);

  if (actions.platform === 'darwin') {
    template.push({
      label: 'Fenêtre',
      submenu: [
        { role: 'minimize', label: 'Réduire' },
        { role: 'zoom', label: 'Zoom' },
        { role: 'close', label: 'Fermer' },
      ],
    });
  }

  template.push(helpMenu);
  return template;
}
