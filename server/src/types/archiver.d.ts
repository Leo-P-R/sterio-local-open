/**
 * Déclarations minimales pour archiver v8 (ESM, ZipArchive).
 * Les @types/archiver ciblent l’ancienne API factory et sont obsolètes ici.
 */

declare module 'archiver' {
  import type { Transform } from 'node:stream';
  import type { ZlibOptions } from 'node:zlib';

  export interface ArchiverOptions {
    zlib?: ZlibOptions;
    store?: boolean;
    forceLocalTime?: boolean;
    forceZip64?: boolean;
  }

  export interface EntryData {
    name: string;
    date?: Date | string;
    mode?: number;
  }

  export class Archiver extends Transform {
    file(filepath: string, data: EntryData): this;
    directory(
      dirpath: string,
      destpath: string | false,
      data?: Partial<EntryData> | ((entry: EntryData) => EntryData),
    ): this;
    append(
      source: Buffer | string | NodeJS.ReadableStream,
      data: EntryData,
    ): this;
    finalize(): Promise<void>;
    pointer(): number;
  }

  export class ZipArchive extends Archiver {
    constructor(options?: ArchiverOptions);
  }

  export class TarArchive extends Archiver {
    constructor(options?: ArchiverOptions);
  }
}
