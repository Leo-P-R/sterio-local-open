/**
 * Téléchargements de la fenêtre.
 *
 * Le chemin est fixé avant de quitter `will-download`. Sur macOS, le poser
 * plus tard (pause, boîte asynchrone, reprise) n’écrit rien : le contenu
 * a déjà été abandonné quand l’utilisateur valide.
 *
 * Pour la boîte « Enregistrer sous », le fichier part donc d’abord dans un
 * dossier temporaire, pendant que la boîte est ouverte. À la validation, on
 * le copie à l’endroit choisi. Il n’est pas ouvert ensuite : l’impression
 * suit un autre chemin. Le dossier forcé des tests écrit directement, sans boîte.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dialog, session, shell, type BrowserWindow, type DownloadItem } from 'electron';

import { downloadDestination, safeDownloadFilename, shouldOpenDownloadedFile } from './download-policy.js';

export interface DownloadInstallOptions {
  getWindow: () => BrowserWindow | null;
  getLastDirectory: () => string;
  rememberDirectory: (directory: string) => void;
  /** Posé par les tests (`STERIO_DOWNLOAD_DIR`). */
  forcedDirectory?: string;
}

/** Attend la fin du téléchargement. `cancelled` compte comme un échec d’écriture. */
function whenDownloadEnds(item: DownloadItem): Promise<'completed' | 'cancelled' | 'interrupted'> {
  return new Promise((resolve) => {
    item.once('done', (_event, state) => {
      resolve(state);
    });
  });
}

function removeTempDir(directory: string): void {
  fs.rmSync(directory, { recursive: true, force: true });
}

/**
 * Branche le geste d’enregistrement sur la session par défaut. Une seule fois.
 */
export function installDownloads(options: DownloadInstallOptions): void {
  session.defaultSession.on('will-download', (_event, item) => {
    const destination = downloadDestination({
      filename: item.getFilename(),
      lastDirectory: options.getLastDirectory(),
      forcedDirectory: options.forcedDirectory,
    });

    if (!destination.interactive) {
      fs.mkdirSync(destination.directory, { recursive: true });
      item.setSavePath(destination.defaultPath);
      return;
    }

    // Dossier temporaire unique : le nom choisi par l’utilisateur n’est pas
    // encore connu, et le chemin doit l’être tout de suite.
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-dl-'));
    const tempPath = path.join(tempDir, safeDownloadFilename(item.getFilename()));
    item.setSavePath(tempPath);

    fs.mkdirSync(destination.directory, { recursive: true });
    const parent = options.getWindow();
    const dialogOptions = {
      title: 'Enregistrer sous',
      defaultPath: destination.defaultPath,
      buttonLabel: 'Enregistrer',
    };
    const pending = parent
      ? dialog.showSaveDialog(parent, dialogOptions)
      : dialog.showSaveDialog(dialogOptions);

    void pending.then((result) => {
      if (result.canceled || !result.filePath) {
        try {
          item.cancel();
        } catch {
          // Déjà terminé : le fichier temporaire sera retiré plus bas.
        }
      }
    });

    void (async () => {
      try {
        const [result, state] = await Promise.all([pending, whenDownloadEnds(item)]);
        if (result.canceled || !result.filePath) {
          return;
        }
        if (state !== 'completed') {
          console.error(
            `[sterio] Enregistrement interrompu (${state}) : ${result.filePath}`,
          );
          const message = 'Le fichier n’a pas pu être enregistré.';
          const detail = 'Réessayez, ou choisissez un autre dossier.';
          if (parent && !parent.isDestroyed()) {
            await dialog.showMessageBox(parent, { type: 'warning', message, detail });
          }
          return;
        }
        fs.mkdirSync(path.dirname(result.filePath), { recursive: true });
        fs.copyFileSync(tempPath, result.filePath);
        options.rememberDirectory(path.dirname(result.filePath));
        if (shouldOpenDownloadedFile(result.filePath, true)) {
          void shell.openPath(result.filePath);
        }
      } catch (error) {
        console.error('[sterio] Copie du téléchargement impossible :', error);
        const message = 'Le fichier n’a pas pu être enregistré.';
        if (parent && !parent.isDestroyed()) {
          await dialog.showMessageBox(parent, {
            type: 'warning',
            message,
            detail: 'Le dossier choisi n’a pas accepté le fichier. Essayez un autre emplacement.',
          });
        }
      } finally {
        removeTempDir(tempDir);
      }
    })();
  });
}
