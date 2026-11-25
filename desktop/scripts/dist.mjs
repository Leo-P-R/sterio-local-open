/**
 * Produit l’application pour le système courant.
 *
 * Linux et Windows : dossier non distribué (`--dir`), sauf si `--appx`
 * est passé : alors, sur Windows seulement, un paquet `.appx` x64 non
 * signé. macOS : DMG universel signé ad hoc (identité « - »). Sur macOS
 * on ne passe pas `--dir` : ce drapeau force une application non
 * distribuée et ignore le DMG. `--dir` ignorerait aussi la cible appx.
 *
 * PGlite est copié hors du regroupement et sorti de l’archive asar,
 * parce qu’il lit ses fichiers `.wasm` sur le disque.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { appxArtifactName, platformPackConfig, storePackageVersion } from './pack-config.mjs';

const require = createRequire(import.meta.url);
const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(desktopRoot, '..');
const releaseDir = path.join(repoRoot, 'release');

const appxCheckOnly = process.argv.includes('--appx-check');
const appxRequested = process.argv.includes('--appx') || appxCheckOnly;
if (appxRequested && process.platform !== 'win32') {
  fail(
    `Le paquet appx se construit sur Windows. Ce poste est ${process.platform}. ` +
      'La cible macOS (DMG) et le dossier Linux ne sont pas modifiés.',
  );
}
if (appxCheckOnly) {
  process.exit(0);
}

function fail(message) {
  console.error(`[sterio] ${message}`);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const rootPackage = readJson(path.join(repoRoot, 'package.json'));
const desktopPackage = readJson(path.join(desktopRoot, 'package.json'));
if (rootPackage.version !== desktopPackage.version) {
  fail(
    `Versions différentes : racine ${rootPackage.version}, desktop ${desktopPackage.version}.`,
  );
}

const clientIndex = path.join(repoRoot, 'client', 'dist', 'index.html');
if (!fs.existsSync(clientIndex)) {
  fail('client/dist est absent. Le script pack compile le client avant cette étape.');
}
const bundle = path.join(desktopRoot, 'pack', 'main.cjs');
if (!fs.existsSync(bundle)) {
  fail('desktop/pack/main.cjs est absent. Lancez d’abord le regroupement.');
}

/** Dossier d’un paquet installé, en remontant depuis son point d’entrée. */
function packageRoot(name) {
  let entry;
  try {
    entry = require.resolve(name);
  } catch {
    entry = require.resolve(`${name}/package.json`);
  }
  let directory = path.dirname(entry);
  for (let depth = 0; depth < 8; depth += 1) {
    const manifest = path.join(directory, 'package.json');
    if (fs.existsSync(manifest)) {
      const pkg = readJson(manifest);
      if (pkg.name === name) {
        return { name, dir: directory, pkg };
      }
    }
    const parent = path.dirname(directory);
    if (parent === directory) {
      break;
    }
    directory = parent;
  }
  throw new Error(`Paquet introuvable : ${name}`);
}

/** Dépendances de production, pour que Node résolve PGlite dans l’app. */
function collectPackages(name, seen = new Map()) {
  if (seen.has(name)) {
    return seen;
  }
  let found;
  try {
    found = packageRoot(name);
  } catch {
    return seen;
  }
  seen.set(name, found);
  const deps = {
    ...(found.pkg.dependencies ?? {}),
    ...(found.pkg.optionalDependencies ?? {}),
  };
  for (const dep of Object.keys(deps)) {
    collectPackages(dep, seen);
  }
  return seen;
}

const packages = [...collectPackages('@electric-sql/pglite').values()];
if (!packages.some((pkg) => pkg.name === '@electric-sql/pglite')) {
  fail('PGlite n’a pas été trouvé dans node_modules.');
}

// Globs relatifs à desktop/. Les node_modules de production (PGlite) sont
// ajoutés par electron-builder. Les motifs négatifs retirent cartes, docs
// et déclarations TypeScript du paquet.
const files = [
  'pack/main.cjs',
  'package.json',
  '!**/*.map',
  '!**/*.md',
  '!**/*.d.ts',
  '!**/*.d.cts',
  '!**/*.ts',
  '!src/**',
  '!scripts/**',
  '!packaging/**',
  '!pack/electron-builder.json',
];

const platform = process.platform;

let platformSlice;
try {
  platformSlice = platformPackConfig(platform, { appx: appxRequested });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
  throw error;
}

const config = {
  appId: 'cloud.sterio.desktop',
  productName: 'Sterio',
  executableName: 'Sterio',
  asar: true,
  compression: 'normal',
  npmRebuild: false,
  asarUnpack: packages.map(
    (pkg) => `**/node_modules/${pkg.name}/**`,
  ),
  directories: {
    output: releaseDir,
    buildResources: path.join(desktopRoot, 'packaging'),
  },
  files,
  extraResources: [
    { from: path.join(repoRoot, 'client', 'dist'), to: 'client' },
    { from: path.join(repoRoot, 'server', 'src', 'db', 'migrations'), to: 'migrations' },
    { from: path.join(repoRoot, 'server', 'assets'), to: 'assets' },
  ],
  ...platformSlice,
};

fs.rmSync(releaseDir, { recursive: true, force: true });
fs.mkdirSync(releaseDir, { recursive: true });
const configPath = path.join(desktopRoot, 'pack', 'electron-builder.json');
fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

// Le binaire npm « electron-builder » est un .cmd sous Windows : spawn
// sans shell ne le trouve pas. On lance le script du paquet avec node.
const builderCli = require.resolve('electron-builder/cli.js');
const builderArgs = ['--config', configPath];
if (platform !== 'darwin' && !appxRequested) {
  // `--dir` force le dossier et ignore la cible du fichier de
  // configuration. On le garde pour Linux et pour le Windows des
  // tests. Le paquet appx ne le passe pas : il annulerait la cible.
  builderArgs.unshift('--dir');
}

// Pas de recherche de certificat dans le trousseau. Sur macOS,
// l’identité « - » de la configuration reste celle qui signe :
// cette variable n’efface pas la signature ad hoc.
const env = {
  ...process.env,
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
};
if (platform === 'darwin') {
  // electron-builder saute la signature quand GITHUB_BASE_REF est posé
  // (détection de pull request dans builder-util isPullRequest), sauf si
  // cette variable vaut true. L’identité reste « - », aucun secret. Sans
  // ça, la CI de PR produirait une app non signée.
  env.CSC_FOR_PULL_REQUEST = 'true';
}
if (appxRequested) {
  // Un certificat trouvé sur le poste signerait le paquet et pourrait
  // remplacer l’éditeur. Le fichier publié doit rester non signé :
  // le Store le signe. Le test d’installation signe une copie, à part.
  delete env.WIN_CSC_LINK;
  delete env.CSC_LINK;
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
}

const built = spawnSync(process.execPath, [builderCli, ...builderArgs], {
  cwd: desktopRoot,
  stdio: 'inherit',
  env,
});
if (built.error) {
  fail(`electron-builder n’a pas démarré : ${built.error.message}`);
}
if (built.status !== 0) {
  fail(`electron-builder a quitté avec le code ${built.status}.`);
}

let dmgPath = null;
let appxPath = null;
if (appxRequested) {
  appxPath = path.join(releaseDir, appxArtifactName(rootPackage.version));
  if (!fs.existsSync(appxPath)) {
    const seen = fs.readdirSync(releaseDir).join(', ') || 'rien';
    fail(`Paquet appx introuvable : ${appxPath}. Contenu de release/ : ${seen}`);
  }
  const forbidden = fs.readdirSync(releaseDir).filter((name) => {
    const lower = name.toLowerCase();
    return (
      lower.endsWith('.exe') ||
      lower.endsWith('.msi') ||
      lower.endsWith('.msix') ||
      lower.endsWith('.blockmap') ||
      lower === 'latest.yml' ||
      lower.startsWith('latest-')
    );
  });
  if (forbidden.length > 0) {
    fail(`Fichier de distribution inattendu à côté du paquet : ${forbidden.join(', ')}`);
  }
}
if (platform === 'darwin') {
  const pattern = platformSlice.dmg?.artifactName;
  if (typeof pattern !== 'string' || !pattern.includes('${ext}')) {
    fail('Nom de DMG absent de la configuration macOS.');
  }
  dmgPath = path.join(releaseDir, pattern.replaceAll('${ext}', 'dmg'));
  if (!fs.existsSync(dmgPath)) {
    fail(`DMG introuvable : ${dmgPath}`);
  }
}

function walk(directory, visit) {
  if (!fs.existsSync(directory)) {
    return;
  }
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(full, visit);
    } else if (entry.isFile()) {
      visit(full);
    }
  }
}

/**
 * Dossier de l’application décompressée. Sur macOS, l’app du DMG est
 * dans `mac-universal`. Les dossiers temporaires d’une construction
 * universelle portent un autre nom : on ne les choisit pas à sa place.
 */
function findPackagedDirectory(directory) {
  const matches = [];
  for (const name of fs.readdirSync(directory)) {
    if (!(name.endsWith('-unpacked') || name === 'mac' || name.startsWith('mac-'))) {
      continue;
    }
    const candidate = path.join(directory, name);
    if (fs.statSync(candidate).isDirectory()) {
      matches.push(candidate);
    }
  }
  const universal = matches.find((candidate) => path.basename(candidate) === 'mac-universal');
  if (universal) {
    return universal;
  }
  return matches[0] ?? null;
}

const unpacked = findPackagedDirectory(releaseDir);
if (!unpacked) {
  fail(`Dossier de l’application introuvable dans ${releaseDir}.`);
}

const wasm = [];
const typescriptSources = [];
const forbiddenPackages = [];
let bytes = 0;
walk(unpacked, (file) => {
  bytes += fs.statSync(file).size;
  if (file.endsWith('.wasm')) {
    wasm.push(file);
  }
  if (file.endsWith('.ts') || file.endsWith('.tsx')) {
    typescriptSources.push(file);
  }
  if (file.includes(`${path.sep}typescript${path.sep}package.json`)) {
    forbiddenPackages.push(file);
  }
  if (file.includes(`${path.sep}electron-builder${path.sep}package.json`)) {
    forbiddenPackages.push(file);
  }
});

const unpackedWasm = wasm.filter((file) => file.includes(`${path.sep}app.asar.unpacked${path.sep}`));
if (unpackedWasm.length === 0) {
  fail(
    'PGlite : aucun .wasm hors de l’archive asar. ' +
      `Fichiers wasm vus : ${wasm.join(', ') || 'aucun'}.`,
  );
}
if (typescriptSources.length > 0) {
  fail(`Sources TypeScript dans l’application : ${typescriptSources.slice(0, 8).join(', ')}`);
}
if (forbiddenPackages.length > 0) {
  fail(`Dépendance de développement embarquée : ${forbiddenPackages.join(', ')}`);
}

const mega = (bytes / (1024 * 1024)).toFixed(1);
console.log(`[sterio] Application empaquetée : ${mega} Mo (${unpacked})`);
console.log(`[sterio] PGlite wasm : ${unpackedWasm.map((file) => path.relative(unpacked, file)).join(', ')}`);
if (dmgPath) {
  console.log(`[sterio] DMG : ${dmgPath}`);
}
if (appxPath) {
  console.log(`[sterio] Paquet Store (non signé) : ${appxPath}`);
  console.log(`[sterio] Version Store : ${storePackageVersion(rootPackage.version)}`);
}

const reportDir = path.join(repoRoot, 'e2e-results');
fs.mkdirSync(reportDir, { recursive: true });
const report = {
  platform,
  arch: process.arch,
  bytes,
  megaBytes: Number(mega),
  unpacked,
  wasm: unpackedWasm.map((file) => path.relative(unpacked, file)),
  packages: packages.map((pkg) => pkg.name),
};
if (dmgPath) {
  report.dmg = dmgPath;
  report.identity = platformSlice.mac.identity;
}
if (appxPath) {
  report.appx = appxPath;
  report.storeVersion = storePackageVersion(rootPackage.version);
  report.identityName = platformSlice.appx.identityName;
}
fs.writeFileSync(
  path.join(reportDir, 'pack-report.json'),
  `${JSON.stringify(report, null, 2)}\n`,
);
