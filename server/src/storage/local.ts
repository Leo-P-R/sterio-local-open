/**
 * Driver disque : clés posix, racine reçue par le constructeur.
 *
 * Pas de layout legacy `attachments/<cycleId>/`. Une clé `users/1/…` devient
 * un chemin sous `rootDir` ; `app-health/canary` aussi.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';

import { assertSafeObjectKey, assertSafePrefix } from './keys.js';
import { StorageNotFoundError, type ObjectStorage } from './types.js';

function isEnoent(err: unknown): boolean {
  return Boolean(
    err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'ENOENT',
  );
}

/**
 * Stockage objet sur le système de fichiers local.
 * Séparateur de clé = `/` (posix), y compris si l’hôte est Windows.
 */
export class LocalObjectStorage implements ObjectStorage {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    if (typeof rootDir !== 'string' || rootDir.trim() === '') {
      throw new Error('Le répertoire racine du stockage local est obligatoire.');
    }
    this.rootDir = path.resolve(rootDir);
  }

  async put(input: { key: string; body: Buffer; contentType?: string }): Promise<void> {
    const absolute = this.resolveObjectPath(input.key);
    await fs.promises.mkdir(path.dirname(absolute), { recursive: true });
    await fs.promises.writeFile(absolute, input.body);
  }

  async getBuffer(key: string): Promise<Buffer> {
    const absolute = this.resolveObjectPath(key);
    try {
      return await fs.promises.readFile(absolute);
    } catch (err) {
      if (isEnoent(err)) {
        throw new StorageNotFoundError(key);
      }
      throw err;
    }
  }

  async getStream(key: string): Promise<Readable> {
    const absolute = this.resolveObjectPath(key);
    try {
      await fs.promises.stat(absolute);
    } catch (err) {
      if (isEnoent(err)) {
        throw new StorageNotFoundError(key);
      }
      throw err;
    }
    return fs.createReadStream(absolute);
  }

  async deleteObject(key: string): Promise<void> {
    const absolute = this.resolveObjectPath(key);
    try {
      await fs.promises.unlink(absolute);
    } catch (err) {
      if (isEnoent(err)) {
        return;
      }
      throw err;
    }
  }

  async deletePrefix(prefix: string): Promise<void> {
    assertSafePrefix(prefix);
    const files = await this.listFilesUnderRoot();
    for (const absolute of files) {
      const relativeKey = this.posixKeyFromAbsolute(absolute);
      if (relativeKey === null) {
        continue;
      }
      if (!relativeKey.startsWith(prefix)) {
        continue;
      }
      try {
        await fs.promises.unlink(absolute);
      } catch (err) {
        if (isEnoent(err)) {
          continue;
        }
        throw err;
      }
    }
    await this.pruneEmptyDirectories(this.rootDir);
  }

  /**
   * Résout la clé posix en chemin absolu et refuse toute sortie de `rootDir`
   * (refuse toute sortie de la racine, même intention que l’ancien chemin PJ).
   */
  private resolveObjectPath(key: string): string {
    assertSafeObjectKey(key);
    const absolute = path.resolve(this.rootDir, ...key.split('/'));
    this.assertInsideRoot(absolute, key);
    return absolute;
  }

  private assertInsideRoot(absolute: string, key: string): void {
    const root = this.rootDir;
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new Error(`Clé de stockage hors racine refusée : ${key}`);
    }
  }

  private posixKeyFromAbsolute(absolute: string): string | null {
    const relative = path.relative(this.rootDir, absolute);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return null;
    }
    return relative.split(path.sep).join('/');
  }

  private async listFilesUnderRoot(): Promise<string[]> {
    return this.walkFiles(this.rootDir);
  }

  private async walkFiles(dir: string): Promise<string[]> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (isEnoent(err)) {
        return [];
      }
      throw err;
    }
    const files: string[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await this.walkFiles(full)));
      } else if (entry.isFile()) {
        files.push(full);
      }
    }
    return files;
  }

  /** Nettoyage best-effort des dossiers devenus vides (jamais `rootDir`). */
  private async pruneEmptyDirectories(dir: string): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        await this.pruneEmptyDirectories(path.join(dir, entry.name));
      }
    }
    if (path.resolve(dir) === this.rootDir) {
      return;
    }
    try {
      const leftover = await fs.promises.readdir(dir);
      if (leftover.length === 0) {
        await fs.promises.rmdir(dir);
      }
    } catch {
      // best-effort : un dossier non vide ou déjà parti n'est pas une erreur métier
    }
  }
}
