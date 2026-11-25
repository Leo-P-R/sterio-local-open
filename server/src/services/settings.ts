/**
 * Service des paramètres applicatifs — une ligne par user (1 user = 1 cabinet).
 */

import { eq } from 'drizzle-orm';
import {
  DEFAULT_UI_PREFERENCES,
  LABEL_CODE_TYPES,
  LABEL_DEFAULT_CODE_TYPE,
  LABEL_DEFAULT_HEIGHT_MM,
  LABEL_DEFAULT_WIDTH_MM,
  LABEL_SIDE_ABSOLUTE_MAX_MM,
  LABEL_SIDE_ABSOLUTE_MIN_MM,
  validateLabelDimensionsMm,
  type AppSettings,
  type LabelCodeType,
  type LabelDimensions,
  type UiPreferences,
  type UpdateSettingsInput,
  type UpdateUiPreferencesInput,
} from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { settings } from '../db/schema.js';
import { ensureSettingsForUser } from '../db/users.js';
import { AppError } from '../errors.js';

function requireLabelSideMm(value: unknown, fieldLabel: string): number {
  const num = Number(value);
  if (!Number.isInteger(num)) {
    throw new AppError(
      `${fieldLabel} doit être un nombre entier (en millimètres).`,
      400,
      'VALIDATION_ERROR',
    );
  }
  if (num < LABEL_SIDE_ABSOLUTE_MIN_MM) {
    throw new AppError(
      `${fieldLabel} doit être d'au moins ${LABEL_SIDE_ABSOLUTE_MIN_MM} mm.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  if (num > LABEL_SIDE_ABSOLUTE_MAX_MM) {
    throw new AppError(
      `${fieldLabel} ne peut pas dépasser ${LABEL_SIDE_ABSOLUTE_MAX_MM} mm.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  return num;
}

function requireLabelCodeType(value: unknown): LabelCodeType {
  if (
    typeof value !== 'string' ||
    !(LABEL_CODE_TYPES as readonly string[]).includes(value)
  ) {
    throw new AppError(
      'Le type de code sur étiquette doit être QR Code, Data Matrix ou Code 128 Auto.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return value as LabelCodeType;
}

function requireOptionalEntityId(
  value: unknown,
  fieldLabel: string,
): number | null {
  if (value === null) {
    return null;
  }
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw new AppError(
      `${fieldLabel} doit être un identifiant entier positif, ou null.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  return num;
}

function requireBoolean(value: unknown, fieldLabel: string): boolean {
  if (typeof value !== 'boolean') {
    throw new AppError(
      `${fieldLabel} doit être un booléen.`,
      400,
      'VALIDATION_ERROR',
    );
  }
  return value;
}

function requireDeviceOrderIds(value: unknown): number[] {
  if (!Array.isArray(value)) {
    throw new AppError(
      'L\u2019ordre des dispositifs doit être un tableau d\u2019identifiants.',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (value.length > 5000) {
    throw new AppError(
      'L\u2019ordre des dispositifs contient trop d\u2019identifiants.',
      400,
      'VALIDATION_ERROR',
    );
  }

  const seen = new Set<number>();
  const ids: number[] = [];
  for (const entry of value) {
    const num = Number(entry);
    if (!Number.isInteger(num) || num < 1) {
      throw new AppError(
        'Chaque identifiant de l\u2019ordre des dispositifs doit être un entier positif.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (seen.has(num)) {
      throw new AppError(
        'L\u2019ordre des dispositifs ne doit pas contenir de doublons.',
        400,
        'VALIDATION_ERROR',
      );
    }
    seen.add(num);
    ids.push(num);
  }
  return ids;
}

function parseDeviceOrderIds(raw: string | null | undefined): number[] {
  if (raw == null || raw.trim() === '') {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const ids: number[] = [];
    const seen = new Set<number>();
    for (const entry of parsed) {
      const num = Number(entry);
      if (!Number.isInteger(num) || num < 1 || seen.has(num)) {
        continue;
      }
      seen.add(num);
      ids.push(num);
    }
    return ids;
  } catch {
    return [];
  }
}

function labelDimensionsFromRow(
  row: typeof settings.$inferSelect | undefined,
): LabelDimensions {
  if (!row) {
    return {
      labelWidthMm: LABEL_DEFAULT_WIDTH_MM,
      labelHeightMm: LABEL_DEFAULT_HEIGHT_MM,
      labelCodeType: LABEL_DEFAULT_CODE_TYPE,
    };
  }
  return {
    labelWidthMm: row.labelWidthMm,
    labelHeightMm: row.labelHeightMm,
    labelCodeType:
      (row.labelCodeType as LabelCodeType | null) ?? LABEL_DEFAULT_CODE_TYPE,
  };
}

function uiPreferencesFromRow(
  row: typeof settings.$inferSelect | undefined,
): UiPreferences {
  if (!row) {
    return { ...DEFAULT_UI_PREFERENCES };
  }
  return {
    lastNormalOperatorId: row.lastNormalOperatorId ?? null,
    lastNormalSterilizerId: row.lastNormalSterilizerId ?? null,
    lastTestOperatorId: row.lastTestOperatorId ?? null,
    lastTestSterilizerId: row.lastTestSterilizerId ?? null,
    showArchivedDevices: row.showArchivedDevices,
    showArchivedOperators: row.showArchivedOperators,
    showArchivedSterilizers: row.showArchivedSterilizers,
    deviceOrderIds: parseDeviceOrderIds(row.deviceOrderIds),
  };
}

export async function getLabelDimensions(
  db: SterioDb,
  userId: number,
): Promise<LabelDimensions> {
  const [row] = await db
    .select()
    .from(settings)
    .where(eq(settings.userId, userId));
  return labelDimensionsFromRow(row);
}

export async function getAppSettings(
  db: SterioDb,
  userId: number,
): Promise<AppSettings> {
  const [row] = await db
    .select()
    .from(settings)
    .where(eq(settings.userId, userId));
  return {
    ...labelDimensionsFromRow(row),
    ...uiPreferencesFromRow(row),
  };
}

export async function getUiPreferences(
  db: SterioDb,
  userId: number,
): Promise<UiPreferences> {
  const [row] = await db
    .select()
    .from(settings)
    .where(eq(settings.userId, userId));
  return uiPreferencesFromRow(row);
}

export async function updateLabelDimensions(
  db: SterioDb,
  userId: number,
  input: UpdateSettingsInput,
): Promise<LabelDimensions> {
  const labelWidthMm = requireLabelSideMm(
    input.labelWidthMm,
    'La largeur d\u2019étiquette',
  );
  const labelHeightMm = requireLabelSideMm(
    input.labelHeightMm,
    'La hauteur d\u2019étiquette',
  );
  const dimsCheck = validateLabelDimensionsMm(labelWidthMm, labelHeightMm);
  if (!dimsCheck.ok) {
    throw new AppError(dimsCheck.message, 400, 'VALIDATION_ERROR');
  }
  const labelCodeType = requireLabelCodeType(input.labelCodeType);

  await ensureSettingsForUser(db, userId);

  await db
    .update(settings)
    .set({
      labelWidthMm,
      labelHeightMm,
      labelCodeType,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(settings.userId, userId));

  return { labelWidthMm, labelHeightMm, labelCodeType };
}

export async function updateUiPreferences(
  db: SterioDb,
  userId: number,
  input: UpdateUiPreferencesInput,
): Promise<UiPreferences> {
  const patch: Partial<{
    lastNormalOperatorId: number | null;
    lastNormalSterilizerId: number | null;
    lastTestOperatorId: number | null;
    lastTestSterilizerId: number | null;
    showArchivedDevices: boolean;
    showArchivedOperators: boolean;
    showArchivedSterilizers: boolean;
    deviceOrderIds: string;
    updatedAt: string;
  }> = {};

  if (input.lastNormalOperatorId !== undefined) {
    patch.lastNormalOperatorId = requireOptionalEntityId(
      input.lastNormalOperatorId,
      'Le dernier opérateur (cycle normal)',
    );
  }
  if (input.lastNormalSterilizerId !== undefined) {
    patch.lastNormalSterilizerId = requireOptionalEntityId(
      input.lastNormalSterilizerId,
      'Le dernier stérilisateur (cycle normal)',
    );
  }
  if (input.lastTestOperatorId !== undefined) {
    patch.lastTestOperatorId = requireOptionalEntityId(
      input.lastTestOperatorId,
      'Le dernier opérateur (cycle de test)',
    );
  }
  if (input.lastTestSterilizerId !== undefined) {
    patch.lastTestSterilizerId = requireOptionalEntityId(
      input.lastTestSterilizerId,
      'Le dernier stérilisateur (cycle de test)',
    );
  }
  if (input.showArchivedDevices !== undefined) {
    patch.showArchivedDevices = requireBoolean(
      input.showArchivedDevices,
      'Afficher les dispositifs archivés',
    );
  }
  if (input.showArchivedOperators !== undefined) {
    patch.showArchivedOperators = requireBoolean(
      input.showArchivedOperators,
      'Afficher les opérateurs archivés',
    );
  }
  if (input.showArchivedSterilizers !== undefined) {
    patch.showArchivedSterilizers = requireBoolean(
      input.showArchivedSterilizers,
      'Afficher les stérilisateurs archivés',
    );
  }
  if (input.deviceOrderIds !== undefined) {
    patch.deviceOrderIds = JSON.stringify(
      requireDeviceOrderIds(input.deviceOrderIds),
    );
  }

  const keysWritten = Object.keys(patch).length;
  if (keysWritten === 0) {
    throw new AppError(
      'Aucune préférence à mettre à jour : fournissez au moins un champ.',
      400,
      'VALIDATION_ERROR',
    );
  }

  patch.updatedAt = new Date().toISOString();

  await ensureSettingsForUser(db, userId);
  await db.update(settings).set(patch).where(eq(settings.userId, userId));

  return getUiPreferences(db, userId);
}
