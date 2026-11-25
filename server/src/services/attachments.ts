/**
 * Service métier — pièces jointes des cycles (PRD §6.1, plan §1.5, ADR 012).
 *
 * Binaires via `getStorage()` (driver local par défaut). Clé objet :
 * `users/{userId}/cycles/{cycleId}/attachments/{attachmentId}/{safeFilename}`.
 * Types acceptés : JPG, PNG, PDF — contrôlés par magic bytes, pas le MIME client.
 * Rename = SQL only (`original_filename`) : l’objet et `stored_path` ne bougent pas.
 */

import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';

import { and, eq, ne, sql } from 'drizzle-orm';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
  type AllowedAttachmentMimeType,
  type Attachment,
} from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { attachments, cycles } from '../db/schema.js';
import { AppError } from '../errors.js';
import {
  buildAttachmentObjectKey,
  cyclePrefix,
  getStorage,
  sha256Hex,
  StorageNotFoundError,
} from '../storage/index.js';

/** Fichier entrant déjà lu en mémoire (après multipart). */
export interface IncomingAttachmentFile {
  /** Nom d’origine fourni par le client. */
  originalFilename: string;
  /** Type MIME déclaré (multipart) — vérifié contre le contenu réel. */
  mimeType: string;
  /** Contenu binaire du fichier. */
  buffer: Buffer;
}

/** Préfixe interne : ligne SQL créée avant `put`, jamais servie en GET /file. */
const PENDING_STORED_PATH_PREFIX = 'pending:';

/**
 * Détecte le type MIME réel d’un buffer via ses magic bytes.
 * JPEG : FF D8 FF — PNG : 89 50 4E 47… — PDF : %PDF
 */
export function detectMimeFromMagicBytes(
  buffer: Buffer,
): AllowedAttachmentMimeType | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return 'application/pdf';
  }
  return null;
}

/**
 * Vérifie qu’un type MIME est autorisé (JPG / PNG / PDF).
 */
export function assertAllowedMimeType(mimeType: string): AllowedAttachmentMimeType {
  const normalized = mimeType.toLowerCase().trim();
  if (
    !(ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(normalized)
  ) {
    throw new AppError(
      'Type de fichier non autorisé. Formats acceptés : JPG, PNG, PDF.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return normalized as AllowedAttachmentMimeType;
}

/**
 * Valide le contenu réel (magic bytes) et sa cohérence avec le MIME déclaré.
 * Retourne le type détecté, qui sera stocké et servi.
 */
export function assertAttachmentContent(
  buffer: Buffer,
  declaredMimeType: string,
): AllowedAttachmentMimeType {
  assertAttachmentSize(buffer.byteLength);
  const declared = assertAllowedMimeType(declaredMimeType);
  const detected = detectMimeFromMagicBytes(buffer);
  if (!detected) {
    throw new AppError(
      'Le contenu du fichier ne correspond pas à un JPG, PNG ou PDF valide.',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (detected !== declared) {
    throw new AppError(
      `Le type déclaré (${declared}) ne correspond pas au contenu réel du fichier (${detected}).`,
      400,
      'VALIDATION_ERROR',
    );
  }
  return detected;
}

/**
 * Vérifie la taille maximale (20 Mo par fichier).
 */
export function assertAttachmentSize(sizeBytes: number): void {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new AppError('Le fichier est vide ou invalide.', 400, 'VALIDATION_ERROR');
  }
  if (sizeBytes > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new AppError(
      `Le fichier dépasse la taille maximale autorisée (${MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024)} Mo).`,
      413,
      'FILE_TOO_LARGE',
    );
  }
}

/**
 * Produit un nom de fichier sûr : basename sanitisé + préfixe unique.
 * Empêche la traversée de chemin et les collisions d’écrasement.
 */
export function buildSafeStoredFilename(originalFilename: string): string {
  const base = path.basename(originalFilename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const truncated = (base || 'fichier').slice(0, 100);
  const unique = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  return `${unique}-${truncated}`;
}

/** Indique une ligne SQL pas encore finalisée (objet absent ou non relié). */
function isPendingStoredPath(storedPath: string): boolean {
  return storedPath.startsWith(PENDING_STORED_PATH_PREFIX);
}

/** Convertit une erreur driver en AppError 500 FR, sans masquer une AppError déjà levée. */
function wrapStorageWriteError(error: unknown, message: string): AppError {
  if (error instanceof AppError) {
    return error;
  }
  return new AppError(message, 500, 'INTERNAL_ERROR');
}

/**
 * Best-effort : retire un objet déjà posé. `deleteObject` est idempotent ;
 * on ignore aussi un échec ici pour remonter l’erreur métier d’origine.
 */
async function deleteObjectBestEffort(key: string): Promise<void> {
  try {
    await getStorage().deleteObject(key);
  } catch {
    // reprise ultérieure possible via deletePrefix / delete cycle
  }
}

/**
 * Supprime tous les objets d’un cycle (préfixe ADR 012, slash final).
 * Idempotent : préfixe vide = succès. Si le driver échoue, on abort
 * (la ligne cycle reste, reprise possible).
 */
export async function deleteCycleStoredObjects(
  userId: number,
  cycleId: number,
): Promise<void> {
  try {
    await getStorage().deletePrefix(cyclePrefix(userId, cycleId));
  } catch (error) {
    throw wrapStorageWriteError(
      error,
      'Impossible de supprimer les fichiers du cycle.',
    );
  }
}

/** Mappe une ligne SQL vers le contrat partagé Attachment (sans `contentSha256`). */
function mapAttachment(row: {
  id: number;
  cycleId: number;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}): Attachment {
  return {
    id: row.id,
    cycleId: row.cycleId,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt,
  };
}

/**
 * Liste les pièces jointes d’un cycle (ordre chronologique).
 */
export async function listAttachments(db: SterioDb, userId: number, cycleId: number): Promise<Attachment[]> {
  const [cycle] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.userId, userId), eq(cycles.id, cycleId)));
  if (!cycle) {
    throw new AppError('Cycle introuvable.', 404, 'NOT_FOUND');
  }

  const rows = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.userId, userId), eq(attachments.cycleId, cycleId)));

  return rows.map(mapAttachment);
}

/**
 * Retourne les métadonnées d’une pièce jointe, ou 404.
 * `storedPath` reste interne (routes) — une clé `pending:` ne doit pas être servie.
 */
export async function getAttachmentById(db: SterioDb, userId: number, id: number): Promise<Attachment & {
  storedPath: string;
}> {
  const [row] = await db.select().from(attachments).where(and(eq(attachments.userId, userId), eq(attachments.id, id)));
  if (!row) {
    throw new AppError('Pièce jointe introuvable.', 404, 'NOT_FOUND');
  }
  return {
    ...mapAttachment(row),
    storedPath: row.storedPath,
  };
}

/**
 * INSERT pending → put → relecture → UPDATE `stored_path`.
 * Jamais de 201 si l’objet n’est pas relisible ; pas d’objet orphelin user-visible.
 */
async function persistUploadedAttachment(
  db: SterioDb,
  userId: number,
  cycleId: number,
  file: IncomingAttachmentFile,
  mimeType: AllowedAttachmentMimeType,
): Promise<Attachment> {
  const digest = sha256Hex(file.buffer);
  const pendingPath = `${PENDING_STORED_PATH_PREFIX}${randomUUID()}`;
  const originalFilename =
    path.basename(file.originalFilename) || 'fichier';

  const [inserted] = await db
    .insert(attachments)
    .values({
      userId,
      cycleId,
      originalFilename,
      storedPath: pendingPath,
      mimeType,
      sizeBytes: file.buffer.byteLength,
      contentSha256: digest,
    })
    .returning();

  if (!inserted) {
    throw new AppError(
      'Impossible d’enregistrer la pièce jointe.',
      500,
      'INTERNAL_ERROR',
    );
  }

  const attachmentId = inserted.id;
  let objectKey: string | null = null;

  try {
    const safeFilename = buildSafeStoredFilename(file.originalFilename);
    objectKey = buildAttachmentObjectKey({
      userId,
      cycleId,
      attachmentId,
      safeFilename,
    });

    try {
      await getStorage().put({
        key: objectKey,
        body: file.buffer,
        contentType: mimeType,
      });
    } catch (error) {
      throw wrapStorageWriteError(
        error,
        'Impossible d’enregistrer le fichier de la pièce jointe.',
      );
    }

    try {
      await getStorage().getBuffer(objectKey);
    } catch (error) {
      throw wrapStorageWriteError(
        error,
        'Le fichier de la pièce jointe n’a pas pu être relu après enregistrement.',
      );
    }

    try {
      const [updated] = await db
        .update(attachments)
        .set({ storedPath: objectKey })
        .where(
          and(eq(attachments.userId, userId), eq(attachments.id, attachmentId)),
        )
        .returning();
      if (!updated) {
        throw new AppError(
          'Impossible de finaliser l’enregistrement de la pièce jointe.',
          500,
          'INTERNAL_ERROR',
        );
      }
      return mapAttachment(updated);
    } catch (error) {
      throw wrapStorageWriteError(
        error,
        'Impossible de finaliser l’enregistrement de la pièce jointe.',
      );
    }
  } catch (error) {
    if (objectKey) {
      await deleteObjectBestEffort(objectKey);
    }
    await db
      .delete(attachments)
      .where(and(eq(attachments.userId, userId), eq(attachments.id, attachmentId)));
    throw error instanceof AppError
      ? error
      : wrapStorageWriteError(
          error,
          'Impossible d’enregistrer le fichier de la pièce jointe.',
        );
  }
}

/**
 * Enregistre une ou plusieurs pièces jointes pour un cycle (objet + base).
 * Le type stocké est celui détecté par magic bytes.
 */
export async function addAttachments(
  db: SterioDb,
  userId: number,
  cycleId: number,
  files: IncomingAttachmentFile[],
): Promise<Attachment[]> {
  if (files.length === 0) {
    throw new AppError(
      'Aucun fichier à déposer. Envoyez au moins un fichier JPG, PNG ou PDF.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const [cycle] = await db
    .select()
    .from(cycles)
    .where(and(eq(cycles.userId, userId), eq(cycles.id, cycleId)));
  if (!cycle) {
    throw new AppError('Cycle introuvable.', 404, 'NOT_FOUND');
  }

  // Validation préalable (taille + magic bytes) avant toute écriture.
  const validated: {
    file: IncomingAttachmentFile;
    mimeType: AllowedAttachmentMimeType;
  }[] = files.map((file) => ({
    file,
    mimeType: assertAttachmentContent(file.buffer, file.mimeType),
  }));

  const created: Attachment[] = [];
  try {
    for (const { file, mimeType } of validated) {
      created.push(
        await persistUploadedAttachment(db, userId, cycleId, file, mimeType),
      );
    }
    return created;
  } catch (error) {
    // Requête multi-fichiers : retirer les PJ déjà finalisées pour rester atomique.
    for (const row of created) {
      try {
        await deleteAttachment(db, userId, row.id);
      } catch {
        // on remonte l’erreur d’origine
      }
    }
    throw error;
  }
}

/**
 * Supprime une pièce jointe : objet d’abord, puis métadonnées.
 * Si le driver échoue (hors objet déjà absent), la ligne SQL reste (reprise).
 */
export async function deleteAttachment(db: SterioDb, userId: number, id: number): Promise<void> {
  const [row] = await db.select().from(attachments).where(and(eq(attachments.userId, userId), eq(attachments.id, id)));
  if (!row) {
    throw new AppError('Pièce jointe introuvable.', 404, 'NOT_FOUND');
  }

  if (!isPendingStoredPath(row.storedPath)) {
    try {
      await getStorage().deleteObject(row.storedPath);
    } catch (error) {
      if (error instanceof StorageNotFoundError) {
        // idempotent : objet déjà absent, on continue vers le SQL
      } else {
        throw wrapStorageWriteError(
          error,
          'Impossible de supprimer le fichier de la pièce jointe.',
        );
      }
    }
  }

  await db.delete(attachments).where(and(eq(attachments.userId, userId), eq(attachments.id, id)));
}

/**
 * Liste les noms de fichiers originaux d’un cycle (pour le rapport PDF).
 */
export async function listAttachmentFilenames(db: SterioDb, userId: number, cycleId: number): Promise<string[]> {
  const rows = await db
    .select({ name: attachments.originalFilename })
    .from(attachments)
    .where(and(eq(attachments.userId, userId), eq(attachments.cycleId, cycleId)));

  return rows.map((row) => row.name);
}

/**
 * Sépare un nom de fichier en stem + extension (avec le point, ou chaîne vide).
 * Ex. `photo-helix.png` → `{ stem: 'photo-helix', extension: '.png' }`.
 */
export function splitFilename(filename: string): {
  stem: string;
  extension: string;
} {
  const base = path.basename(filename.trim() || 'fichier');
  const extension = path.extname(base);
  const stem =
    extension.length > 0 ? base.slice(0, -extension.length) : base;
  return { stem, extension };
}

/**
 * Longueur maximale du stem après trim (hors extension figée).
 * Garde le nom d’affichage raisonnable pour UI / Content-Disposition / export.
 */
export const MAX_ATTACHMENT_STEM_LENGTH = 200;

/**
 * Valide et normalise le stem saisi par l’utilisateur.
 * - trim ;
 * - retire l’extension figée si elle a été retapée par erreur ;
 * - refuse vide, séparateurs de chemin, caractères de contrôle.
 */
export function normalizeAttachmentStem(
  rawStem: string,
  frozenExtension: string,
): string {
  let stem = rawStem.trim();
  if (!stem) {
    throw new AppError(
      'Le nom de fichier ne peut pas être vide.',
      400,
      'VALIDATION_ERROR',
    );
  }

  // Si l’utilisateur retape l’extension (ex. « photo.png » alors que .png est figé),
  // on la retire pour éviter « photo.png.png ».
  if (
    frozenExtension.length > 0 &&
    stem.toLowerCase().endsWith(frozenExtension.toLowerCase())
  ) {
    stem = stem.slice(0, -frozenExtension.length).trim();
  }

  if (!stem) {
    throw new AppError(
      'Le nom de fichier ne peut pas être vide.',
      400,
      'VALIDATION_ERROR',
    );
  }

  if (stem.includes('/') || stem.includes('\\') || stem.includes('\0')) {
    throw new AppError(
      'Le nom de fichier contient des caractères non autorisés.',
      400,
      'VALIDATION_ERROR',
    );
  }

  // Caractères de contrôle (hors tabulation rare — on refuse tout < 0x20).
  for (let i = 0; i < stem.length; i += 1) {
    if (stem.charCodeAt(i) < 0x20) {
      throw new AppError(
        'Le nom de fichier contient des caractères non autorisés.',
        400,
        'VALIDATION_ERROR',
      );
    }
  }

  if (stem.length > MAX_ATTACHMENT_STEM_LENGTH) {
    throw new AppError(
      `Le nom de fichier est trop long (maximum ${MAX_ATTACHMENT_STEM_LENGTH} caractères).`,
      400,
      'VALIDATION_ERROR',
    );
  }

  return stem;
}

/**
 * Renomme l’affichage d’une pièce jointe (stem uniquement).
 *
 * Ne touche **pas** à l’objet ni à `stored_path` : l’accès reste par id,
 * la sauvegarde / restauration restent cohérentes. Seul `original_filename`
 * change (UI, Content-Disposition, listes PDF, noms dans l’export historique).
 *
 * Homonymes refusés dans le même cycle (comparaison insensible à la casse).
 */
export async function renameAttachment(
  db: SterioDb,
  userId: number,
  id: number,
  rawStem: string,
): Promise<Attachment> {
  const [row] = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.userId, userId), eq(attachments.id, id)));
  if (!row) {
    throw new AppError('Pièce jointe introuvable.', 404, 'NOT_FOUND');
  }

  const { extension } = splitFilename(row.originalFilename);
  const stem = normalizeAttachmentStem(rawStem, extension);
  const newFilename = `${stem}${extension}`;

  // Idempotent : même nom (casse identique) → pas d’écriture inutile.
  if (newFilename === row.originalFilename) {
    return mapAttachment(row);
  }

  // Unicité dans le cycle : un autre fichier ne doit pas déjà porter ce nom.
  const [conflict] = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(
      and(
        eq(attachments.cycleId, row.cycleId),
        ne(attachments.id, id),
        sql`lower(${attachments.originalFilename}) = lower(${newFilename})`,
      ),
    );

  if (conflict) {
    throw new AppError(
      `Une pièce jointe nommée « ${newFilename} » existe déjà pour ce cycle.`,
      409,
      'CONFLICT',
    );
  }

  const [updated] = await db
    .update(attachments)
    .set({ originalFilename: newFilename })
    .where(and(eq(attachments.userId, userId), eq(attachments.id, id)))
    .returning();

  return mapAttachment(updated!);
}
