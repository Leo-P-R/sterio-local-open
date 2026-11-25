/**
 * Regroupe le process principal et le serveur en un seul module ESM.
 * `@electric-sql/pglite` reste dehors : il charge ses fichiers `.wasm`
 * depuis son propre dossier, qui sera dépaqueté de l’archive asar.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as esbuild from 'esbuild';

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// CommonJS : Fastify et ses dépendances font des require() dynamiques,
// que le format ESM d’esbuild refuse. PGlite expose un point d’entrée
// CommonJS, donc il reste externe et se charge par require.
await esbuild.build({
  entryPoints: [path.join(desktopRoot, 'src/main.ts')],
  outfile: path.join(desktopRoot, 'pack/main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron', '@electric-sql/pglite'],
  legalComments: 'none',
  logLevel: 'info',
});
