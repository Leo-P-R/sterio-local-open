/**
 * Sauvegardes ZIP automatiques du poste (R11).
 *
 * Le ZIP est celui de l’export manuel (`buildExportArchive`, format
 * `sterio-saas-v1`). Ce module ne lit pas `process.env` : le dossier par
 * défaut est déjà résolu par le point d’entrée et fourni dans le contexte.
 *
 * Écriture : copie vers un fichier partiel sur le volume de destination,
 * vérification yauzl, puis seulement `rename` dans le même dossier.
 * La rotation ne supprime que des `sterio-sauvegarde-*.zip` enfants directs
 * de ce dossier, jamais un export manuel, un texte, un dossier ou un lien.
 */

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { eq } from 'drizzle-orm';
import type { BackupAlert, BackupErrorCode, BackupStatus } from '@sterio/shared';
import * as yauzl from 'yauzl';

import { getDb, type SterioDb } from '../db/index.js';
import { cycles, devices, operators, sterilizers, traceabilityDossiers } from '../db/schema.js';
import {
  readWorkstationDocument,
  updateWorkstationDocument,
} from '../desktop/workstation-file.js';
import { AppError } from '../errors.js';
import {
  buildExportArchive,
  cleanupExportTempDir,
  formatExportTimestamp,
  SAAS_EXPORT_MANIFEST,
  type ExportArchiveResult,
} from './export.js';
import { restoreFromArchive } from './import.js';
import { acquireRestoreLock, isRestoreInProgress, releaseRestoreLock } from './restore-lock.js';

/** Une sauvegarde réussie de moins de 20 h n’est pas refaite par le planificateur. */
export const BACKUP_MIN_SUCCESS_AGE_MS = 20 * 60 * 60 * 1000;

/** Au-delà, le tableau de bord signale que plus aucune sauvegarde n’a abouti. */
export const BACKUP_STALE_MS = 7 * 24 * 60 * 60 * 1000;

/** Période du planificateur. Le déclenchement réel dépend aussi des 20 h. */
export const BACKUP_INTERVAL_MS = 60 * 60 * 1000;

/** Partiel abandonné : on peut le retirer après une heure, pas avant. */
export const BACKUP_PARTIAL_MAX_AGE_MS = 60 * 60 * 1000;

const RETAIN_DEFAULT = 10;
const RETAIN_MIN = 3;
const RETAIN_MAX = 60;

/** Nom publié. Le groupe date et le groupe heure servent au tri et au libellé. */
const STAMPED_BACKUP_FILENAME = /^sterio-sauvegarde-(\d{8})-(\d{6})\.zip$/;

/** Seuls ces fichiers peuvent être supprimés par la rotation. */
const DELETABLE_BACKUP_FILENAME = /^sterio-sauvegarde-[A-Za-z0-9._-]+\.zip$/;

/** Partiel de l’écriture en cours. Rien d’autre ne porte ce préfixe. */
const PARTIAL_BACKUP_FILENAME = /^\.sterio-partiel-[A-Za-z0-9]+\.zip$/;

const STALE_ALERT_MESSAGE =
  'Aucune sauvegarde n’a réussi depuis plus de 7 jours. Vérifiez le dossier dans Paramètres.';

/** Textes stockés dans `config.json` et montrés à l’utilisateur. */
export const BACKUP_ERROR_TEXT: Record<BackupErrorCode, string> = {
  not_found: 'Le dossier de sauvegarde est introuvable.',
  access_denied: 'L’accès au dossier de sauvegarde est refusé.',
  disk_full: 'Le disque est plein : la sauvegarde n’a pas pu être écrite.',
  invalid_archive: 'La sauvegarde produite est illisible et n’a pas été conservée.',
  in_progress: 'Une restauration est en cours. La sauvegarde reprendra ensuite.',
  unknown: 'La sauvegarde automatique a échoué.',
};

const ERROR_CODES = new Set<BackupErrorCode>([
  'not_found',
  'access_denied',
  'disk_full',
  'invalid_archive',
  'in_progress',
  'unknown',
]);

/** Échec déjà classé. Le message est celui qui sera enregistré. */
export class BackupFailure extends Error {
  readonly backupCode: BackupErrorCode;

  constructor(backupCode: BackupErrorCode, message?: string) {
    super(message ?? BACKUP_ERROR_TEXT[backupCode]);
    this.name = 'BackupFailure';
    this.backupCode = backupCode;
  }
}

export interface BackupSettings {
  enabled: boolean;
  directory: string | null;
  retainCount: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastResult: 'success' | 'failed' | null;
  lastErrorCode: BackupErrorCode | null;
  lastErrorMessage: string | null;
  restoreOfferDismissed: boolean;
}

/** Contexte d’une sauvegarde. Le dossier par défaut vient du pont, pas de l’environnement. */
export interface BackupRunContext {
  dataDir: string;
  userId: number;
  defaultDirectory: string;
  db?: SterioDb;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

type BackupReason = 'scheduled' | 'manual' | 'preimport' | 'postimport';

export interface PublishVerifiedZipOptions {
  /** Remplace la vérification yauzl. Les tests s’en servent pour figer l’instant du rename. */
  verify?: (partialPath: string) => Promise<void>;
}

function randomToken(length: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = randomBytes(length);
  let token = '';
  for (const byte of bytes) {
    token += alphabet[byte % alphabet.length]!;
  }
  return token;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function systemCode(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Classe une erreur d’écriture. Le message renvoyé est celui stocké, pas la pile. */
export function classifyBackupError(error: unknown): { code: BackupErrorCode; message: string } {
  if (error instanceof BackupFailure) {
    return { code: error.backupCode, message: error.message };
  }
  const code = systemCode(error);
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return { code: 'not_found', message: BACKUP_ERROR_TEXT.not_found };
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return { code: 'access_denied', message: BACKUP_ERROR_TEXT.access_denied };
  }
  if (code === 'ENOSPC') {
    return { code: 'disk_full', message: BACKUP_ERROR_TEXT.disk_full };
  }
  return { code: 'unknown', message: BACKUP_ERROR_TEXT.unknown };
}

function toBackupFailure(error: unknown): BackupFailure {
  if (error instanceof BackupFailure) {
    return error;
  }
  const classified = classifyBackupError(error);
  return new BackupFailure(classified.code, classified.message);
}

function normalizeRetainCount(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < RETAIN_MIN ||
    value > RETAIN_MAX
  ) {
    return RETAIN_DEFAULT;
  }
  return value;
}

function normalizeDirectory(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function normalizeInstant(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function normalizeResult(value: unknown): 'success' | 'failed' | null {
  return value === 'success' || value === 'failed' ? value : null;
}

function normalizeErrorCode(value: unknown): BackupErrorCode | null {
  return typeof value === 'string' && ERROR_CODES.has(value as BackupErrorCode)
    ? (value as BackupErrorCode)
    : null;
}

/** Réglages lus dans `config.json`. Toute valeur invalide retombe sur le défaut. */
export function readBackupSettings(dataDir: string): BackupSettings {
  const backup = readWorkstationDocument(dataDir).backup;
  const raw = isRecord(backup) ? backup : {};
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    directory: normalizeDirectory(raw.directory),
    retainCount: normalizeRetainCount(raw.retainCount),
    lastAttemptAt: normalizeInstant(raw.lastAttemptAt),
    lastSuccessAt: normalizeInstant(raw.lastSuccessAt),
    lastResult: normalizeResult(raw.lastResult),
    lastErrorCode: normalizeErrorCode(raw.lastErrorCode),
    lastErrorMessage: typeof raw.lastErrorMessage === 'string' ? raw.lastErrorMessage : null,
    restoreOfferDismissed: raw.restoreOfferDismissed === true,
  };
}

function effectiveDirectory(settings: BackupSettings, defaultDirectory: string): string {
  return settings.directory ?? defaultDirectory.trim();
}

function patchBackup(dataDir: string, patch: Record<string, unknown>): void {
  if (dataDir.trim() === '') {
    return;
  }
  updateWorkstationDocument(dataDir, (current) => {
    const backup = isRecord(current.backup) ? { ...current.backup } : {};
    return { ...current, backup: { ...backup, ...patch } };
  });
}

/**
 * Vrai si le planificateur doit lancer une sauvegarde.
 * Pas dû : désactivé, succès de moins de 20 h, ou restauration en cours.
 */
export function isBackupDue(input: {
  enabled: boolean;
  lastSuccessAt: string | null;
  now: Date;
  restoreInProgress: boolean;
}): boolean {
  if (!input.enabled || input.restoreInProgress) {
    return false;
  }
  if (!input.lastSuccessAt) {
    return true;
  }
  const then = Date.parse(input.lastSuccessAt);
  if (Number.isNaN(then)) {
    return true;
  }
  return input.now.getTime() - then >= BACKUP_MIN_SUCCESS_AGE_MS;
}

/**
 * Alerte du tableau de bord.
 * Rien au premier lancement (aucune tentative, aucun succès).
 * Un échec prime sur une sauvegarde trop ancienne.
 */
export function buildBackupAlert(
  settings: Pick<BackupSettings, 'enabled' | 'lastResult' | 'lastSuccessAt' | 'lastErrorMessage'>,
  now: Date,
): BackupAlert | null {
  if (settings.lastResult === 'failed') {
    const message = settings.lastErrorMessage?.trim()
      ? settings.lastErrorMessage
      : BACKUP_ERROR_TEXT.unknown;
    return { reason: 'failed', message };
  }
  if (!settings.enabled || !settings.lastSuccessAt) {
    return null;
  }
  const then = Date.parse(settings.lastSuccessAt);
  if (Number.isNaN(then) || now.getTime() - then <= BACKUP_STALE_MS) {
    return null;
  }
  return { reason: 'stale', message: STALE_ALERT_MESSAGE };
}

/** « 22/11/2026 à 09:07 » à partir du nom. Les secondes du fichier n’apparaissent pas. */
export function backupLabelFromFilename(filename: string): string | null {
  const match = STAMPED_BACKUP_FILENAME.exec(filename);
  if (!match) {
    return null;
  }
  const date = match[1] ?? '';
  const time = match[2] ?? '';
  return `${date.slice(6, 8)}/${date.slice(4, 6)}/${date.slice(0, 4)} à ${time.slice(0, 2)}:${time.slice(2, 4)}`;
}

function fileStaysInside(directory: string, full: string): boolean {
  try {
    const realDir = fs.realpathSync(directory);
    const realFile = fs.realpathSync(full);
    const relative = path.relative(realDir, realFile);
    return (
      relative !== '' &&
      !relative.startsWith('..') &&
      !path.isAbsolute(relative) &&
      !relative.includes(path.sep)
    );
  } catch {
    return false;
  }
}

/**
 * Fichier régulier, enfant direct, dont le chemin réel ne sort pas du dossier.
 * Un lien n’est pas un fichier : on ne le suit pas.
 */
function isDeletableRegularFile(directory: string, name: string, pattern: RegExp): boolean {
  if (!pattern.test(name) || name !== path.basename(name)) {
    return false;
  }
  const full = path.join(directory, name);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(full);
  } catch {
    return false;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    return false;
  }
  return fileStaysInside(directory, full);
}

function unlinkIfStillSafe(directory: string, name: string, pattern: RegExp): void {
  if (!isDeletableRegularFile(directory, name, pattern)) {
    return;
  }
  fs.unlinkSync(path.join(directory, name));
}

/**
 * Retire les partiels trop anciens de CE dossier.
 * Le partiel de la tentative en cours est supprimé par son chemin exact, ailleurs.
 */
export function sweepStalePartials(
  directory: string,
  nowMs: number,
  maxAgeMs = BACKUP_PARTIAL_MAX_AGE_MS,
): void {
  let names: string[];
  try {
    names = fs.readdirSync(directory);
  } catch {
    return;
  }
  for (const name of names) {
    if (!PARTIAL_BACKUP_FILENAME.test(name)) {
      continue;
    }
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(path.join(directory, name));
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.isSymbolicLink() || nowMs - stat.mtimeMs < maxAgeMs) {
      continue;
    }
    unlinkIfStillSafe(directory, name, PARTIAL_BACKUP_FILENAME);
  }
}

interface BackupCandidate {
  name: string;
  stamp: number;
  mtimeMs: number;
}

/**
 * Garde les `retainCount` archives les plus récentes.
 * L’horodatage du nom prime ; l’heure de modification départage.
 * Un fichier sans horodatage lisible est traité comme le plus ancien.
 */
export function rotateBackupFiles(directory: string, retainCount: number): void {
  let names: string[];
  try {
    names = fs.readdirSync(directory);
  } catch {
    return;
  }
  const candidates: BackupCandidate[] = [];
  for (const name of names) {
    if (!isDeletableRegularFile(directory, name, DELETABLE_BACKUP_FILENAME)) {
      continue;
    }
    const match = STAMPED_BACKUP_FILENAME.exec(name);
    let mtimeMs = 0;
    try {
      mtimeMs = fs.lstatSync(path.join(directory, name)).mtimeMs;
    } catch {
      continue;
    }
    candidates.push({
      name,
      stamp: match ? Number((match[1] ?? '') + (match[2] ?? '')) : Number.NEGATIVE_INFINITY,
      mtimeMs,
    });
  }
  candidates.sort(
    (a, b) => b.stamp - a.stamp || b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name),
  );
  for (const extra of candidates.slice(retainCount)) {
    unlinkIfStillSafe(directory, extra.name, DELETABLE_BACKUP_FILENAME);
  }
}

async function readZipEntry(zipfile: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
  const stream = await zipfile.openReadStreamPromise(entry);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}

/** L’archive s’ouvre et porte le manifeste SaaS. Sinon ce n’est pas un succès. */
export async function assertReadableSaasZip(zipPath: string): Promise<void> {
  let zipfile: yauzl.ZipFile;
  try {
    zipfile = await yauzl.openPromise(zipPath, { lazyEntries: true });
  } catch {
    throw new BackupFailure('invalid_archive');
  }

  try {
    let manifest: Buffer | null = null;
    let hasData = false;
    for await (const entry of zipfile.eachEntry()) {
      if (entry.fileName === 'manifest.json') {
        manifest = await readZipEntry(zipfile, entry);
      } else if (entry.fileName === 'data.json') {
        hasData = true;
      }
    }
    if (!manifest || !hasData) {
      throw new BackupFailure('invalid_archive');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(manifest.toString('utf8')) as unknown;
    } catch {
      throw new BackupFailure('invalid_archive');
    }
    if (!isRecord(parsed)) {
      throw new BackupFailure('invalid_archive');
    }
    if (
      parsed.engine !== SAAS_EXPORT_MANIFEST.engine ||
      parsed.format !== SAAS_EXPORT_MANIFEST.format
    ) {
      throw new BackupFailure('invalid_archive');
    }
  } finally {
    zipfile.close();
  }
}

/**
 * Publie un ZIP déjà produit.
 * La copie puis le renommage ont lieu dans le dossier de destination :
 * le `rename` final ne traverse pas deux volumes.
 * Le nom définitif n’existe qu’après la vérification du partiel.
 */
export async function publishVerifiedZip(
  sourceZipPath: string,
  destinationDirectory: string,
  finalName: string,
  options?: PublishVerifiedZipOptions,
): Promise<void> {
  if (!DELETABLE_BACKUP_FILENAME.test(finalName)) {
    throw new BackupFailure('unknown');
  }
  const verify = options?.verify ?? assertReadableSaasZip;
  const partialPath = path.join(destinationDirectory, `.sterio-partiel-${randomToken(12)}.zip`);
  const finalPath = path.join(destinationDirectory, finalName);

  try {
    await fs.promises.copyFile(sourceZipPath, partialPath);
    await verify(partialPath);
    if (fs.existsSync(finalPath)) {
      throw new BackupFailure('unknown');
    }
    await fs.promises.rename(partialPath, finalPath);
  } catch (error) {
    unlinkIfStillSafe(destinationDirectory, path.basename(partialPath), PARTIAL_BACKUP_FILENAME);
    throw error instanceof BackupFailure ? error : toBackupFailure(error);
  }
}

/** Archive horodatée la plus récente, ou null si le dossier est illisible ou vide. */
export function findLatestStampedBackup(
  directory: string,
): { name: string; label: string } | null {
  let names: string[];
  try {
    names = fs.readdirSync(directory);
  } catch {
    return null;
  }
  let best: { name: string; label: string; stamp: number; mtimeMs: number } | null = null;
  for (const name of names) {
    const label = backupLabelFromFilename(name);
    if (!label || !isDeletableRegularFile(directory, name, STAMPED_BACKUP_FILENAME)) {
      continue;
    }
    const match = STAMPED_BACKUP_FILENAME.exec(name);
    if (!match) {
      continue;
    }
    let mtimeMs = 0;
    try {
      mtimeMs = fs.lstatSync(path.join(directory, name)).mtimeMs;
    } catch {
      continue;
    }
    const stamp = Number((match[1] ?? '') + (match[2] ?? ''));
    if (!best || stamp > best.stamp || (stamp === best.stamp && mtimeMs > best.mtimeMs)) {
      best = { name, label, stamp, mtimeMs };
    }
  }
  return best ? { name: best.name, label: best.label } : null;
}

async function isBusinessDataEmpty(db: SterioDb, userId: number): Promise<boolean> {
  const tables = [devices, sterilizers, operators, cycles, traceabilityDossiers] as const;
  for (const table of tables) {
    const rows = await db
      .select({ id: table.id })
      .from(table)
      .where(eq(table.userId, userId))
      .limit(1);
    if (rows.length > 0) {
      return false;
    }
  }
  return true;
}

function clockOf(ctx: BackupRunContext): {
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
} {
  return {
    now: ctx.now ?? (() => new Date()),
    sleep:
      ctx.sleep ??
      ((ms: number) =>
        new Promise((resolve) => {
          setTimeout(resolve, ms);
        })),
  };
}

async function allocateBackupFilename(
  directory: string,
  now: () => Date,
  sleep: (ms: number) => Promise<void>,
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = now();
    const name = `sterio-sauvegarde-${formatExportTimestamp(current)}.zip`;
    try {
      fs.lstatSync(path.join(directory, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return name;
      }
      throw error;
    }
    await sleep(Math.max(1, 1000 - current.getMilliseconds()));
  }
  throw new BackupFailure('unknown');
}

function rememberFailure(dataDir: string, at: string, failure: BackupFailure): void {
  patchBackup(dataDir, {
    lastAttemptAt: at,
    lastResult: 'failed',
    lastErrorCode: failure.backupCode,
    lastErrorMessage: failure.message,
  });
}

function rememberSuccess(dataDir: string, at: string): void {
  patchBackup(dataDir, {
    lastAttemptAt: at,
    lastSuccessAt: at,
    lastResult: 'success',
    lastErrorCode: null,
    lastErrorMessage: null,
  });
}

/**
 * Produit une archive et la publie.
 * « Sauvegarder maintenant » ignore l’activation et l’âge de 20 h.
 * Le filet avant import et l’archive d’après restauration ignorent le verrou :
 * c’est l’import qui le tient déjà.
 */
async function performBackup(ctx: BackupRunContext, reason: BackupReason): Promise<void> {
  if (ctx.dataDir.trim() === '') {
    throw new BackupFailure('unknown', 'Le dossier de données du poste n’est pas configuré.');
  }
  const { now, sleep } = clockOf(ctx);

  // Le filet d’import et la sauvegarde qui le suit tiennent déjà le verrou.
  if (reason !== 'preimport' && reason !== 'postimport' && isRestoreInProgress(ctx.userId)) {
    const failure = new BackupFailure('in_progress');
    rememberFailure(ctx.dataDir, now().toISOString(), failure);
    throw failure;
  }

  const settings = readBackupSettings(ctx.dataDir);
  if (reason === 'scheduled') {
    if (
      !isBackupDue({
        enabled: settings.enabled,
        lastSuccessAt: settings.lastSuccessAt,
        now: now(),
        restoreInProgress: false,
      })
    ) {
      return;
    }
    if (await isBusinessDataEmpty(ctx.db ?? getDb(), ctx.userId)) {
      return;
    }
  }

  const directory = effectiveDirectory(settings, ctx.defaultDirectory);
  if (directory === '') {
    const failure = new BackupFailure('unknown', 'Le dossier de sauvegarde n’est pas configuré.');
    rememberFailure(ctx.dataDir, now().toISOString(), failure);
    throw failure;
  }

  let exported: ExportArchiveResult | null = null;
  try {
    await fs.promises.mkdir(directory, { recursive: true });
    sweepStalePartials(directory, now().getTime());
    const filename = await allocateBackupFilename(directory, now, sleep);
    exported = await buildExportArchive(ctx.userId, { db: ctx.db ?? getDb() });
    await publishVerifiedZip(exported.archivePath, directory, filename);
    rememberSuccess(ctx.dataDir, now().toISOString());
    try {
      rotateBackupFiles(directory, settings.retainCount);
    } catch (error) {
      console.error('[sterio] Rotation des sauvegardes :', error);
    }
  } catch (error) {
    const failure = toBackupFailure(error);
    try {
      rememberFailure(ctx.dataDir, now().toISOString(), failure);
    } catch (recordError) {
      console.error('[sterio] Impossible d’enregistrer l’échec de sauvegarde :', recordError);
    }
    throw failure;
  } finally {
    if (exported) {
      cleanupExportTempDir(exported.tempDir);
    }
  }
}

let chain: Promise<void> = Promise.resolve();

/** Une seule sauvegarde à la fois. La suivante attend, même si la précédente a échoué. */
function enqueue(task: () => Promise<void>): Promise<void> {
  const run = chain.then(task, task);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Attend la sauvegarde déjà engagée. L’arrêt du serveur s’en sert avant de fermer PGlite. */
export function whenBackupIdle(): Promise<void> {
  return chain;
}

export async function runManualBackup(ctx: BackupRunContext): Promise<void> {
  await enqueue(() => performBackup(ctx, 'manual'));
}

export async function runPreImportBackup(ctx: BackupRunContext): Promise<void> {
  await enqueue(() => performBackup(ctx, 'preimport'));
}

/**
 * Après une restauration réussie.
 * Le filet préalable a photographié l’état d’avant (souvent une base vide) :
 * sans cette seconde archive, elle deviendrait la plus récente et masquerait
 * les données qu’on vient de remettre en place.
 */
export async function runPostRestoreBackup(ctx: BackupRunContext): Promise<void> {
  await enqueue(() => performBackup(ctx, 'postimport'));
}

export async function runScheduledBackup(ctx: BackupRunContext): Promise<void> {
  if (ctx.dataDir.trim() === '') {
    return;
  }
  const settings = readBackupSettings(ctx.dataDir);
  const now = clockOf(ctx).now();
  if (
    !isBackupDue({
      enabled: settings.enabled,
      lastSuccessAt: settings.lastSuccessAt,
      now,
      restoreInProgress: isRestoreInProgress(ctx.userId),
    })
  ) {
    return;
  }
  // Rien à protéger, et une archive vide deviendrait la « plus récente »
  // alors qu’une sauvegarde antérieure est peut-être proposée à la restauration.
  if (await isBusinessDataEmpty(ctx.db ?? getDb(), ctx.userId)) {
    return;
  }
  await enqueue(() => performBackup(ctx, 'scheduled'));
}

function backupRefusal(error: unknown, prefix: string): AppError {
  if (error instanceof AppError && error.code === 'BACKUP_FAILED') {
    return error;
  }
  const message =
    error instanceof BackupFailure ? error.message : classifyBackupError(error).message;
  return new AppError(`${prefix} ${message} Aucune donnée n’a été modifiée.`, 409, 'BACKUP_FAILED');
}

/** Sauvegarde préalable à un import. L’échec devient un refus 409, sans toucher aux données. */
export async function runPreImportBackupOrRefuse(ctx: BackupRunContext): Promise<void> {
  try {
    await runPreImportBackup(ctx);
  } catch (error) {
    throw backupRefusal(error, 'L’import est refusé : la sauvegarde préalable a échoué.');
  }
}

export async function getBackupStatus(ctx: BackupRunContext): Promise<BackupStatus> {
  const settings = readBackupSettings(ctx.dataDir);
  const directory = effectiveDirectory(settings, ctx.defaultDirectory);
  const now = clockOf(ctx).now();
  const latest = directory === '' ? null : findLatestStampedBackup(directory);
  const empty = await isBusinessDataEmpty(ctx.db ?? getDb(), ctx.userId);
  const restoreOffer =
    !settings.restoreOfferDismissed && empty && latest
      ? { filename: latest.name, label: latest.label }
      : null;
  return {
    enabled: settings.enabled,
    directory,
    customDirectory: settings.directory,
    retainCount: settings.retainCount,
    lastAttemptAt: settings.lastAttemptAt,
    lastSuccessAt: settings.lastSuccessAt,
    lastResult: settings.lastResult,
    lastErrorCode: settings.lastErrorCode,
    lastErrorMessage: settings.lastErrorMessage,
    alert: buildBackupAlert(settings, now),
    restoreOffer,
  };
}

export function updateBackupSettings(
  dataDir: string,
  input: { enabled?: boolean; retainCount?: number },
): void {
  updateWorkstationDocument(dataDir, (current) => {
    const backup = isRecord(current.backup) ? { ...current.backup } : {};
    if (input.enabled !== undefined) {
      backup.enabled = input.enabled;
    }
    if (input.retainCount !== undefined) {
      backup.retainCount = input.retainCount;
    }
    return { ...current, backup };
  });
}

export function saveBackupDirectory(dataDir: string, directory: string): void {
  patchBackup(dataDir, { directory });
}

export function dismissRestoreOffer(dataDir: string): void {
  patchBackup(dataDir, { restoreOfferDismissed: true });
}

/**
 * Restaure l’archive la plus récente.
 * Elle est choisie avant la sauvegarde préalable : le filet crée un nouveau
 * ZIP, qui ne doit pas devenir celui qu’on réinjecte.
 */
export async function restoreLatestBackup(ctx: BackupRunContext): Promise<void> {
  const settings = readBackupSettings(ctx.dataDir);
  const directory = effectiveDirectory(settings, ctx.defaultDirectory);
  const latest = directory === '' ? null : findLatestStampedBackup(directory);
  if (!latest || path.basename(latest.name) !== latest.name) {
    throw new AppError('Aucune sauvegarde automatique à restaurer.', 404, 'BACKUP_NOT_FOUND');
  }
  const zipPath = path.join(directory, latest.name);
  acquireRestoreLock(ctx.userId);
  try {
    await restoreFromArchive(zipPath, ctx.userId, {
      db: ctx.db,
      beforeApply: async () => {
        try {
          await runPreImportBackup(ctx);
        } catch (error) {
          throw backupRefusal(
            error,
            'La restauration est refusée : la sauvegarde préalable a échoué.',
          );
        }
      },
    });
    try {
      await runPostRestoreBackup(ctx);
    } catch (error) {
      // Les données sont déjà restaurées. L’échec reste dans config.json
      // et le tableau de bord le signale ; on ne fait pas croire à un refus.
      console.error('[sterio] Sauvegarde après restauration :', error);
    }
  } finally {
    releaseRestoreLock(ctx.userId);
  }
}

export interface BackupScheduler {
  /** Attend la sauvegarde déjà commencée, puis oublie l’intervalle. */
  stop: () => Promise<void>;
}

/**
 * Au démarrage, puis toutes les heures. Le premier passage est différé
 * (`setImmediate`) pour rendre l’URL du serveur sans attendre le ZIP.
 * `stop` attend une sauvegarde déjà engagée : PGlite ne se ferme pas au milieu.
 */
export function startBackupScheduler(ctx: BackupRunContext): BackupScheduler {
  let stopping = false;
  let depth = 0;
  const idle: Array<() => void> = [];

  const enter = (): void => {
    depth += 1;
  };
  const leave = (): void => {
    depth -= 1;
    if (depth === 0) {
      const waiting = idle.splice(0);
      for (const resolve of waiting) {
        resolve();
      }
    }
  };
  const waitUntilIdle = (): Promise<void> => {
    if (depth === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      idle.push(resolve);
    });
  };

  const tick = (): void => {
    if (stopping) {
      return;
    }
    enter();
    void (async () => {
      try {
        await runScheduledBackup(ctx);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'échec inconnu';
        console.error(`[sterio] Sauvegarde automatique : ${message}`);
      } finally {
        leave();
      }
    })();
  };

  const immediate = setImmediate(tick);
  immediate.unref?.();
  const timer = setInterval(tick, BACKUP_INTERVAL_MS);
  timer.unref?.();

  return {
    stop: async () => {
      stopping = true;
      clearImmediate(immediate);
      clearInterval(timer);
      await waitUntilIdle();
      await whenBackupIdle();
    },
  };
}
