/**
 * Journaux du poste dans `sterio-data/logs/`.
 *
 * Un seul fichier actif, `sterio.log`, plus quatre archives. Chaque fichier
 * est borné à 1 Mo : le dossier ne dépasse pas environ 5 Mo. Les écritures
 * sont synchrones pour qu’un arrêt brutal garde la dernière ligne.
 */

import fs from 'node:fs';
import path from 'node:path';

/** Taille maximale du fichier actif avant rotation. */
export const LOG_MAX_BYTES = 1_048_576;

/** Nombre d’archives conservées (`sterio.1.log` … `sterio.4.log`). */
export const LOG_MAX_GENERATIONS = 4;

export interface LogFile {
  readonly filePath: string;
  write(chunk: string): void;
}

/** Ouvre (ou crée) le journal du dossier donné. */
export function openLogFile(logsDir: string): LogFile {
  fs.mkdirSync(logsDir, { recursive: true });
  const filePath = path.join(logsDir, 'sterio.log');

  function rotate(): void {
    const oldest = path.join(logsDir, `sterio.${LOG_MAX_GENERATIONS}.log`);
    fs.rmSync(oldest, { force: true });
    for (let generation = LOG_MAX_GENERATIONS - 1; generation >= 1; generation -= 1) {
      const source = path.join(logsDir, `sterio.${generation}.log`);
      if (fs.existsSync(source)) {
        fs.renameSync(source, path.join(logsDir, `sterio.${generation + 1}.log`));
      }
    }
    if (fs.existsSync(filePath)) {
      fs.renameSync(filePath, path.join(logsDir, 'sterio.1.log'));
    }
  }

  return {
    filePath,
    write(chunk: string) {
      if (chunk.length === 0) {
        return;
      }
      const bytes = Buffer.byteLength(chunk);
      let size = 0;
      try {
        size = fs.statSync(filePath).size;
      } catch {
        size = 0;
      }
      if (size > 0 && size + bytes > LOG_MAX_BYTES) {
        rotate();
      }
      fs.appendFileSync(filePath, chunk);
    },
  };
}

/**
 * Recopie la sortie du process dans le journal.
 * Le journal n’écrit pas sur la console : pas de boucle.
 */
export function teeProcessOutput(log: LogFile): void {
  const wrap = (stream: NodeJS.WriteStream): void => {
    const original = stream.write.bind(stream) as typeof stream.write;
    stream.write = ((chunk: unknown, encoding?: unknown, callback?: unknown): boolean => {
      const text =
        typeof chunk === 'string' ? chunk : Buffer.isBuffer(chunk) ? chunk.toString('utf8') : '';
      if (text.length > 0) {
        log.write(text);
      }
      if (typeof encoding === 'function') {
        return original(chunk as never, encoding as never);
      }
      return original(chunk as never, encoding as never, callback as never);
    }) as typeof stream.write;
  };
  wrap(process.stdout);
  wrap(process.stderr);
}

/**
 * Ajoute une ligne à un fichier borné (journal réseau).
 * Au-delà de `maxBytes`, le fichier courant devient `.1` et on repart de zéro.
 */
export function appendBoundedLine(filePath: string, line: string, maxBytes = 262_144): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = line.endsWith('\n') ? line : `${line}\n`;
  let size = 0;
  try {
    size = fs.statSync(filePath).size;
  } catch {
    size = 0;
  }
  if (size > maxBytes) {
    const previous = `${filePath}.1`;
    fs.rmSync(previous, { force: true });
    fs.renameSync(filePath, previous);
  }
  fs.appendFileSync(filePath, text);
}
