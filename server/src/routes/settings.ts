/**
 * Routes REST — paramètres applicatifs (PRD §6.6).
 *
 * - `GET /api/settings` : étiquettes + préférences UI ;
 * - `PUT /api/settings` : mise à jour des dimensions / type de code uniquement ;
 * - `PATCH /api/settings/preferences` : mise à jour partielle des préférences UI ;
 * - `GET /api/settings/code-preview.png` : aperçu PNG du symbole (payload d’exemple fixe) ;
 * - `GET /api/settings/label-layout` : blocs visibles de l’étiquette d’exemple.
 */

import type { FastifyInstance } from 'fastify';
import type {
  AppSettings,
  LabelCodeType,
  LabelDimensions,
  LabelLayout,
  UiPreferences,
  UpdateSettingsInput,
  UpdateUiPreferencesInput,
} from '@sterio/shared';
import {
  LABEL_CODE_TYPES,
  LABEL_SIDE_ABSOLUTE_MAX_MM,
  LABEL_SIDE_ABSOLUTE_MIN_MM,
  validateLabelDimensionsMm,
} from '@sterio/shared';

import { getDb } from '../db/index.js';
import { AppError } from '../errors.js';
import { buildLabelLayout, PREVIEW_LABEL_CONTENT } from '../pdf/label-layout.js';
import { generateLabelCodePng } from '../pdf/label-code.js';
import {
  getAppSettings,
  getLabelDimensions,
  updateLabelDimensions,
  updateUiPreferences,
} from '../services/settings.js';
import { requireUserId } from '../user-context.js';

/** Identifiant d’exemple pour l’aperçu PNG (même valeur que l’UI Paramètres). */
const PREVIEW_SAMPLE_PAYLOAD = '20260729-S01-158-01';

/** Taille raster carrée (QR / Data Matrix) pour l’aperçu Paramètres. */
const PREVIEW_SQUARE_PX = 160;

/** Dimensions raster bande (Code 128) pour l’aperçu Paramètres. */
const PREVIEW_BAR_WIDTH_PX = 280;
const PREVIEW_BAR_HEIGHT_PX = 56;

/**
 * Indique si le type de code produit un symbole carré (QR, Data Matrix).
 */
function isSquareLabelCodeType(type: LabelCodeType): boolean {
  return type === 'qr' || type === 'datamatrix';
}

/**
 * Résout le type de code demandé pour l’aperçu : query optionnelle ou valeur sauvegardée.
 */
function resolvePreviewCodeType(
  queryType: unknown,
  savedType: LabelCodeType,
): LabelCodeType {
  if (queryType === undefined || queryType === null || queryType === '') {
    return savedType;
  }

  if (typeof queryType !== 'string') {
    throw new AppError(
      'Le paramètre « type » de l’aperçu de code est invalide.',
      400,
      'VALIDATION_ERROR',
    );
  }

  if (!(LABEL_CODE_TYPES as readonly string[]).includes(queryType)) {
    throw new AppError(
      `Type de code invalide : « ${queryType} ». Valeurs autorisées : ${LABEL_CODE_TYPES.join(', ')}.`,
      400,
      'VALIDATION_ERROR',
    );
  }

  return queryType as LabelCodeType;
}

/** Entier strict en millimètres : « 0 » ou un nombre sans zéro de tête, sans décimale. */
const STRICT_MILLIMETER = /^(0|[1-9]\d*)$/;

/**
 * Lit un paramètre dans l’URL brute.
 * On ne passe pas par l’objet query de Fastify, qui peut transformer un nombre.
 */
function readRawQueryParam(url: string, name: string): string | undefined {
  const query = url.split('?')[1] ?? '';
  const value = new URLSearchParams(query).get(name);
  return value === null ? undefined : value;
}

/**
 * Lit un millimètre tel qu’il a été écrit.
 * « 20.5 » ou une valeur absente est un refus, pas un arrondi.
 */
function parseMillimeterQuery(value: string | undefined, message: string): number {
  if (value === undefined || !STRICT_MILLIMETER.test(value)) {
    throw new AppError(message, 400, 'VALIDATION_ERROR');
  }
  return Number(value);
}

/** Type de code autorisé, sinon refus explicite. */
function parseLabelCodeTypeQuery(value: string | undefined): LabelCodeType {
  if (
    value === undefined ||
    !(LABEL_CODE_TYPES as readonly string[]).includes(value)
  ) {
    throw new AppError('Le type de code est invalide.', 400, 'VALIDATION_ERROR');
  }
  return value as LabelCodeType;
}

/** Schéma Fastify du corps de mise à jour des paramètres d’étiquette. */
const settingsBodySchema = {
  type: 'object',
  required: ['labelWidthMm', 'labelHeightMm', 'labelCodeType'],
  additionalProperties: false,
  properties: {
    labelWidthMm: {
      type: 'integer',
      minimum: LABEL_SIDE_ABSOLUTE_MIN_MM,
      maximum: LABEL_SIDE_ABSOLUTE_MAX_MM,
    },
    labelHeightMm: {
      type: 'integer',
      minimum: LABEL_SIDE_ABSOLUTE_MIN_MM,
      maximum: LABEL_SIDE_ABSOLUTE_MAX_MM,
    },
    labelCodeType: {
      type: 'string',
      enum: [...LABEL_CODE_TYPES],
    },
  },
} as const;

/**
 * Schéma Fastify du patch préférences UI — tous les champs optionnels,
 * au moins une propriété attendue (validé aussi côté service).
 */
const uiPreferencesBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    lastNormalOperatorId: { type: ['integer', 'null'], minimum: 1 },
    lastNormalSterilizerId: { type: ['integer', 'null'], minimum: 1 },
    lastTestOperatorId: { type: ['integer', 'null'], minimum: 1 },
    lastTestSterilizerId: { type: ['integer', 'null'], minimum: 1 },
    showArchivedDevices: { type: 'boolean' },
    showArchivedOperators: { type: 'boolean' },
    showArchivedSterilizers: { type: 'boolean' },
    deviceOrderIds: {
      type: 'array',
      maxItems: 5000,
      items: { type: 'integer', minimum: 1 },
    },
  },
} as const;

/**
 * Enregistre les routes de lecture / écriture des paramètres.
 */
export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  /** Connexion Drizzle à la requête (pas de cache de handle). */
  const db = () => getDb();

  app.get('/api/settings', async (request): Promise<AppSettings> => {
    return await getAppSettings(db(), requireUserId(request));
  });

  app.put<{ Body: UpdateSettingsInput }>(
    '/api/settings',
    { schema: { body: settingsBodySchema } },
    async (request): Promise<LabelDimensions> => {
      return await updateLabelDimensions(db(), requireUserId(request), request.body);
    },
  );

  app.patch<{ Body: UpdateUiPreferencesInput }>(
    '/api/settings/preferences',
    { schema: { body: uiPreferencesBodySchema } },
    async (request): Promise<UiPreferences> => {
      return await updateUiPreferences(db(), requireUserId(request), request.body);
    },
  );

  /**
   * Mise en page de l’étiquette d’exemple pour une taille et un type de code.
   * Les millimètres sont lus comme du texte : un nombre non entier est refusé.
   * Aucune coordonnée n’est renvoyée, et aucune donnée du cabinet n’est lue.
   */
  app.get(
    '/api/settings/label-layout',
    async (request): Promise<LabelLayout> => {
      requireUserId(request);
      const widthMm = parseMillimeterQuery(
        readRawQueryParam(request.url, 'widthMm'),
        'La largeur doit être un nombre entier de millimètres.',
      );
      const heightMm = parseMillimeterQuery(
        readRawQueryParam(request.url, 'heightMm'),
        'La hauteur doit être un nombre entier de millimètres.',
      );
      const codeType = parseLabelCodeTypeQuery(readRawQueryParam(request.url, 'codeType'));
      const dimensions = validateLabelDimensionsMm(widthMm, heightMm);
      if (!dimensions.ok) {
        throw new AppError(dimensions.message, 400, 'VALIDATION_ERROR');
      }
      return await buildLabelLayout(PREVIEW_LABEL_CONTENT, widthMm, heightMm, codeType);
    },
  );

  /**
   * Aperçu PNG du symbole d’étiquette — payload fixe, dimensions adaptées au type.
   * Query `type` optionnelle : sinon le type sauvegardé en base est utilisé.
   */
  app.get<{ Querystring: { type?: string } }>(
    '/api/settings/code-preview.png',
    async (request, reply) => {
      const saved = await getLabelDimensions(db(), requireUserId(request));
      const codeType = resolvePreviewCodeType(
        request.query.type,
        saved.labelCodeType,
      );

      const isSquare = isSquareLabelCodeType(codeType);
      const pixelWidth = isSquare ? PREVIEW_SQUARE_PX : PREVIEW_BAR_WIDTH_PX;
      const pixelHeight = isSquare ? PREVIEW_SQUARE_PX : PREVIEW_BAR_HEIGHT_PX;

      const png = await generateLabelCodePng({
        type: codeType,
        payload: PREVIEW_SAMPLE_PAYLOAD,
        pixelWidth,
        pixelHeight,
      });

      return reply
        .header('Content-Type', 'image/png')
        .header('Cache-Control', 'no-store')
        .send(Buffer.from(png));
    },
  );
}
