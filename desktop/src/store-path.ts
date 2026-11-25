/**
 * Chemin que l’Explorateur Windows peut ouvrir pour un paquet du Store.
 *
 * Sous MSIX, l’application écrit dans `AppData\Roaming`. Windows redirige
 * ces écritures vers `Local\Packages\<famille>\LocalCache\Roaming`, sans
 * changer le chemin vu par le processus. L’Explorateur n’a pas l’identité
 * du paquet : il cherche le dossier Roaming, qui n’existe pas, et affiche
 * « Emplacement non disponible ».
 *
 * Les lectures et écritures de l’application restent sur le chemin
 * virtuel. Seuls l’affichage et l’ouverture passent par le chemin réel.
 */

/** Contexte lu au démarrage, sans appeler Electron dans les tests. */
export interface StoreFolderContext {
  /** Vrai pour un paquet MSIX, ou un exécutable installé sous WindowsApps. */
  windowsStore: boolean;
  /** `AppData\Roaming` du compte, tel que le processus le nomme. */
  roamingAppData: string;
  /** `AppData\Local` du compte. La chaîne sert à construire le chemin, pas à y écrire. */
  localAppData: string;
  /** Chemin de l’exécutable, d’où l’on lit la famille du paquet. */
  execPath: string;
}

/**
 * Famille du paquet d’après le dossier d’installation.
 * `...\WindowsApps\Strio.Strio_0.9.2.0_x64__n2wn62cxsvy6t\...`
 * donne `Strio.Strio_n2wn62cxsvy6t`.
 */
export function packageFamilyNameFromInstallPath(execPath: string): string | null {
  const parts = execPath.split(/[/\\]/);
  const index = parts.findIndex((part) => part.toLowerCase() === 'windowsapps');
  if (index < 0) {
    return null;
  }
  const folder = parts[index + 1];
  if (!folder) {
    return null;
  }
  const match = /^(.+)_(\d+\.\d+\.\d+\.\d+)_([A-Za-z0-9]+)__(.+)$/.exec(folder);
  if (!match) {
    return null;
  }
  const name = match[1];
  const publisherId = match[4];
  if (!name || !publisherId) {
    return null;
  }
  return `${name}_${publisherId}`;
}

/** Vrai quand ce processus est l’application installée depuis le Store. */
export function isWindowsStoreApp(options: {
  platform: string;
  windowsStore: boolean;
  execPath: string;
}): boolean {
  if (options.platform !== 'win32') {
    return false;
  }
  if (options.windowsStore) {
    return true;
  }
  return packageFamilyNameFromInstallPath(options.execPath) !== null;
}

function normalize(value: string): string {
  return value.replace(/[\\/]+/g, '/').replace(/\/+$/, '');
}

function separatorOf(value: string): '\\' | '/' {
  return value.includes('\\') ? '\\' : '/';
}

/**
 * Traduit un dossier sous `AppData\Roaming` vers son emplacement réel
 * dans le paquet. Tout autre chemin (Documents, dossier de test) est
 * rendu tel quel.
 */
export function pathForExplorer(logicalPath: string, context: StoreFolderContext): string {
  if (!context.windowsStore) {
    return logicalPath;
  }
  const family = packageFamilyNameFromInstallPath(context.execPath);
  const roaming = normalize(context.roamingAppData);
  const local = normalize(context.localAppData);
  const logical = normalize(logicalPath);
  if (!family || roaming === '' || local === '') {
    return logicalPath;
  }
  const prefix = `${roaming}/`;
  if (!logical.toLowerCase().startsWith(prefix.toLowerCase())) {
    return logicalPath;
  }
  const relative = logical.slice(prefix.length);
  const rebuilt = `${local}/Packages/${family}/LocalCache/Roaming/${relative}`;
  return separatorOf(logicalPath) === '\\' ? rebuilt.replaceAll('/', '\\') : rebuilt;
}
