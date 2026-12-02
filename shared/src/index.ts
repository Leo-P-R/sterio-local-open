/**
 * Package partagé Stério — types et constantes communs au client et au serveur.
 *
 * Ce module centralise les contrats de données pour éviter les divergences
 * entre l’API Fastify et le front React (PRD §9).
 */

/** Statuts possibles d’un cycle de stérilisation (PRD §7). */
export type CycleStatus = 'conforme' | 'non_conforme' | 'test';

/**
 * Type de symbologie encodant l’identifiant unique sur l’étiquette (PRD §6.6).
 * QR Code par défaut ; Data Matrix et Code 128 Auto sont des alternatives scannables.
 */
export type LabelCodeType = 'qr' | 'datamatrix' | 'code128';

/** Valeurs autorisées pour `labelCodeType` — source unique pour validation API et UI. */
export const LABEL_CODE_TYPES: readonly LabelCodeType[] = [
  'qr',
  'datamatrix',
  'code128',
];

/** Type de code appliqué aux nouvelles étiquettes si aucun paramètre n’est enregistré. */
export const LABEL_DEFAULT_CODE_TYPE: LabelCodeType = 'qr';

/** Libellés français affichés dans l’UI Paramètres pour chaque type de code. */
export const LABEL_CODE_TYPE_LABELS: Record<LabelCodeType, string> = {
  qr: 'QR Code',
  datamatrix: 'Data Matrix',
  code128: 'Code 128 Auto',
};

/** Dimensions et type de code d’étiquette (singleton settings). */
export interface LabelDimensions {
  /**
   * Largeur en mm (défaut 32).
   * Garde-fous orientation-agnostiques : voir `validateLabelDimensionsMm`.
   */
  labelWidthMm: number;
  /**
   * Hauteur en mm (défaut 57).
   * Garde-fous orientation-agnostiques : voir `validateLabelDimensionsMm`.
   */
  labelHeightMm: number;
  /** Symbologie du code-barres / QR encodant l’identifiant unique. */
  labelCodeType: LabelCodeType;
}

/** Corps de mise à jour des paramètres d’étiquette (PRD §6.6). */
export interface UpdateSettingsInput {
  labelWidthMm: number;
  labelHeightMm: number;
  labelCodeType: LabelCodeType;
}

/**
 * Préférences UI persistées dans le singleton `settings`.
 * Mémoires wizard distinctes (normal vs test), cases « Afficher les archivés »,
 * et ordre personnalisé du catalogue Dispositifs (drag-and-drop).
 */
export interface UiPreferences {
  /** Dernier opérateur — parcours cycle normal (`null` = aucune mémoire). */
  lastNormalOperatorId: number | null;
  /** Dernier stérilisateur — parcours cycle normal. */
  lastNormalSterilizerId: number | null;
  /** Dernier opérateur — parcours cycle de test. */
  lastTestOperatorId: number | null;
  /** Dernier stérilisateur — parcours cycle de test. */
  lastTestSterilizerId: number | null;
  /** Afficher les dispositifs archivés dans le catalogue. */
  showArchivedDevices: boolean;
  /** Afficher les opérateurs archivés dans le catalogue. */
  showArchivedOperators: boolean;
  /** Afficher les stérilisateurs archivés dans le catalogue. */
  showArchivedSterilizers: boolean;
  /**
   * Ordre d’affichage souhaité des dispositifs (ids dans l’ordre).
   * Les ids inconnus / nouveaux sont placés en fin ; les archivés sont
   * toujours regroupés après les actifs à l’affichage.
   */
  deviceOrderIds: number[];
}

/**
 * Corps de mise à jour partielle des préférences UI (`PATCH /settings/preferences`).
 * Seules les clés fournies sont écrites en base.
 */
export interface UpdateUiPreferencesInput {
  lastNormalOperatorId?: number | null;
  lastNormalSterilizerId?: number | null;
  lastTestOperatorId?: number | null;
  lastTestSterilizerId?: number | null;
  showArchivedDevices?: boolean;
  showArchivedOperators?: boolean;
  showArchivedSterilizers?: boolean;
  /** Remplace entièrement l’ordre personnalisé des dispositifs. */
  deviceOrderIds?: number[];
}

/** Réponse complète de `GET /settings` : étiquettes + préférences UI. */
export type AppSettings = LabelDimensions & UiPreferences;

/** Valeurs par défaut des préférences UI (base neuve ou ligne settings incomplète). */
export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  lastNormalOperatorId: null,
  lastNormalSterilizerId: null,
  lastTestOperatorId: null,
  lastTestSterilizerId: null,
  showArchivedDevices: false,
  showArchivedOperators: false,
  showArchivedSterilizers: false,
  deviceOrderIds: [],
};

/**
 * Minimal shape needed to apply a custom device catalogue order.
 * Kept loose so the helper works with API `Device` and lighter list DTOs.
 */
export interface OrderableDevice {
  id: number;
  name: string;
  archived: boolean;
}

/**
 * Trie un sous-ensemble selon `orderIds` : ids connus d’abord (dans cet ordre),
 * puis les absents de la préférence en fin, A→Z (fr) pour stabilité.
 */
function sortGroupByOrder<T extends OrderableDevice>(
  group: T[],
  orderIds: number[],
): T[] {
  const byId = new Map(group.map((d) => [d.id, d]));
  const ordered: T[] = [];
  const seen = new Set<number>();

  for (const id of orderIds) {
    const device = byId.get(id);
    if (device) {
      ordered.push(device);
      seen.add(id);
    }
  }

  const missing = group
    .filter((d) => !seen.has(d.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  return [...ordered, ...missing];
}

/**
 * Applique l’ordre personnalisé des dispositifs pour l’affichage.
 *
 * Règles métier :
 * - actifs d’abord, selon `orderIds` (nouveaux / absents → fin des actifs, A→Z) ;
 * - archivés ensuite, même logique d’ordre relatif ;
 * - `orderIds` vide → actifs A→Z puis archivés A→Z.
 */
export function applyDeviceOrder<T extends OrderableDevice>(
  devices: T[],
  orderIds: number[],
): T[] {
  const active = devices.filter((d) => !d.archived);
  const archived = devices.filter((d) => d.archived);

  if (orderIds.length === 0) {
    const byName = (a: T, b: T) => a.name.localeCompare(b.name, 'fr');
    return [...active.sort(byName), ...archived.sort(byName)];
  }

  return [
    ...sortGroupByOrder(active, orderIds),
    ...sortGroupByOrder(archived, orderIds),
  ];
}

/**
 * Fusionne un nouvel ordre d’actifs avec les ids archivés déjà mémorisés.
 * Les actifs réordonnés viennent en tête ; les ids non actifs de l’ancienne
 * préférence sont conservés ensuite (pour ne pas perdre leur place relative
 * au moment d’une réactivation).
 */
export function mergeDeviceOrderAfterReorder(
  previousOrderIds: number[],
  reorderedActiveIds: number[],
): number[] {
  const activeSet = new Set(reorderedActiveIds);
  const preservedTail = previousOrderIds.filter((id) => !activeSet.has(id));
  return [...reorderedActiveIds, ...preservedTail];
}

/** Réponse normalisée de la route santé. */
export interface HealthResponse {
  status: 'ok';
  /** Horodatage ISO du serveur au moment de la réponse. */
  timestamp: string;
}

/**
 * Dossier du poste que l’interface peut demander d’ouvrir.
 * `data` : données du cabinet. `logs` : journaux.
 * Aucun chemin arbitraire n’est accepté.
 */
export type DesktopFolderTarget = 'data' | 'logs';

/**
 * À propos du poste, affiché dans Paramètres.
 * Les chemins sont ceux de cet ordinateur. La licence et l’URL du code
 * sont des constantes de l’application, pas des réglages.
 */
export interface DesktopAbout {
  appVersion: string;
  /** `process.platform` (`darwin`, `win32`, `linux`…). */
  platform: string;
  /** Nom affiché du système (macOS, Windows, Linux). */
  platformLabel: string;
  dataDir: string;
  logsDir: string;
  /** Identifiant SPDX. */
  license: 'AGPL-3.0-only';
  /**
   * Dépôt du code source. L’utilisateur l’ouvre ; l’application ne le
   * télécharge pas toute seule.
   */
  sourceUrl: string;
}

/**
 * Vérification de version sur macOS.
 * `availableVersion` est sans le `v`, prêt pour le bandeau.
 * `unsupported` : Linux, Windows, ou le navigateur de développement.
 * Une erreur réseau devient `unavailable` et n’est pas affichée.
 */
export interface DesktopUpdateStatus {
  supported: boolean;
  availableVersion: string | null;
  downloadPageUrl: string;
  state: 'unsupported' | 'pending' | 'current' | 'available' | 'unavailable';
}

export {
  DOWNLOAD_PAGE_URL,
  GITHUB_LATEST_RELEASE_URL,
  UPDATE_CHECK_INTERVAL_MS,
  isNewerRelease,
  isVersionCheckRequest,
  shouldRunScheduledCheck,
  unsupportedUpdateStatus,
  updateBannerLabel,
  versionWithoutPrefix,
} from './update.js';

/** Résultat de l’ouverture d’un dossier du poste. */
export interface OpenDesktopFolderResult {
  ok: boolean;
  /** Présent quand l’ouverture est impossible (navigateur, dossier refusé). */
  message?: string;
}

/** Forme normalisée des erreurs API renvoyées au client. */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

/**
 * Garde-fous d’étiquette orientation-agnostiques (équivalent 20×30 → 100×150).
 * On ne distingue plus largeur/hauteur : seul le petit et le grand côté comptent.
 * Ainsi 20×30 et 30×20 sont tous deux valides (même taille physique).
 */
/** Petit côté minimum (mm). */
export const LABEL_MIN_SHORT_SIDE_MM = 20;
/** Grand côté minimum (mm). */
export const LABEL_MIN_LONG_SIDE_MM = 30;
/** Petit côté maximum (mm) — plafonne le rectangle 100×150. */
export const LABEL_MAX_SHORT_SIDE_MM = 100;
/** Grand côté maximum (mm). */
export const LABEL_MAX_LONG_SIDE_MM = 150;

/**
 * Bornes absolues d’un côté (inputs HTML / schéma JSON par champ).
 * Les contraintes croisées (petit/grand côté) sont appliquées ensuite.
 */
export const LABEL_SIDE_ABSOLUTE_MIN_MM = LABEL_MIN_SHORT_SIDE_MM;
export const LABEL_SIDE_ABSOLUTE_MAX_MM = LABEL_MAX_LONG_SIDE_MM;

/** Dimensions par défaut des étiquettes (PRD §8.2). */
export const LABEL_DEFAULT_WIDTH_MM = 32;
export const LABEL_DEFAULT_HEIGHT_MM = 57;

/**
 * Valide un couple largeur×hauteur déjà parsés en entiers.
 * Règles : petit côté ∈ [20, 100], grand côté ∈ [30, 150].
 */
export function validateLabelDimensionsMm(
  widthMm: number,
  heightMm: number,
): { ok: true } | { ok: false; message: string } {
  const shortSide = Math.min(widthMm, heightMm);
  const longSide = Math.max(widthMm, heightMm);

  if (shortSide < LABEL_MIN_SHORT_SIDE_MM) {
    return {
      ok: false,
      message: `Le petit côté de l’étiquette doit mesurer au moins ${LABEL_MIN_SHORT_SIDE_MM} mm.`,
    };
  }
  if (longSide < LABEL_MIN_LONG_SIDE_MM) {
    return {
      ok: false,
      message: `Le grand côté de l’étiquette doit mesurer au moins ${LABEL_MIN_LONG_SIDE_MM} mm.`,
    };
  }
  if (shortSide > LABEL_MAX_SHORT_SIDE_MM) {
    return {
      ok: false,
      message: `Le petit côté de l’étiquette ne peut pas dépasser ${LABEL_MAX_SHORT_SIDE_MM} mm.`,
    };
  }
  if (longSide > LABEL_MAX_LONG_SIDE_MM) {
    return {
      ok: false,
      message: `Le grand côté de l’étiquette ne peut pas dépasser ${LABEL_MAX_LONG_SIDE_MM} mm.`,
    };
  }
  return { ok: true };
}

/**
 * Blocs d’une étiquette conforme, dans l’ordre d’empilement.
 * `code` est le symbole ; les autres sont du texte.
 */
export type LabelLayoutBlockId =
  | 'code'
  | 'uniqueId'
  | 'deviceName'
  | 'dlu'
  | 'cycleNumber'
  | 'sterilizer'
  | 'sterilizedOn';

/**
 * Présence d’un bloc sur l’étiquette, sans coordonnées.
 * `lines` reprend le texte réellement prévu (déjà coupé en lignes).
 * `visible` : le bloc est dessiné. `insidePage` : il tient dans la page.
 */
export interface LabelLayoutBlock {
  id: LabelLayoutBlockId;
  lines: string[];
  visible: boolean;
  insidePage: boolean;
}

/**
 * Mise en page calculée pour une taille et un type de code donnés.
 * Sert à l’aperçu : le contenu d’exemple est fixe, les coordonnées restent côté serveur.
 */
export interface LabelLayout {
  widthMm: number;
  heightMm: number;
  codeType: LabelCodeType;
  blocks: LabelLayoutBlock[];
}

// ---------------------------------------------------------------------------
// Dispositifs (PRD §6.2)
// ---------------------------------------------------------------------------

/** Dispositif médical du catalogue paramétrable. */
export interface Device {
  id: number;
  name: string;
  /**
   * Catégorie informative (PRD §6.2) — facultative.
   * Absence matérialisée par une chaîne vide (pas de NULL en base).
   */
  category: string;
  /** Durée de validité après stérilisation, en jours (> 0). */
  dluDays: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Corps de création d’un dispositif. */
export interface CreateDeviceInput {
  name: string;
  /** Facultatif — omis ou vide → stocké comme `""`. */
  category?: string;
  dluDays: number;
}

/** Corps de mise à jour d’un dispositif. */
export interface UpdateDeviceInput {
  name: string;
  /** Facultatif — omis ou vide → stocké comme `""`. */
  category?: string;
  dluDays: number;
}

// ---------------------------------------------------------------------------
// Stérilisateurs (PRD §6.3)
// ---------------------------------------------------------------------------

/** Stérilisateur (autoclave) du cabinet. */
export interface Sterilizer {
  id: number;
  name: string;
  /** Code court unique (S01, S02…) — attribué automatiquement à la création. */
  shortCode: string;
  /** Dernier numéro de cycle validé (≥ 0). */
  currentCycleNumber: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Corps de création d’un stérilisateur. */
export interface CreateSterilizerInput {
  name: string;
  currentCycleNumber: number;
}

/** Corps de mise à jour d’un stérilisateur (compteur corrigeable manuellement). */
export interface UpdateSterilizerInput {
  name: string;
  currentCycleNumber: number;
}

// ---------------------------------------------------------------------------
// Opérateurs (PRD §6.4)
// ---------------------------------------------------------------------------

/** Opérateur autorisé à enregistrer des cycles. */
export interface Operator {
  id: number;
  name: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Corps de création d’un opérateur. */
export interface CreateOperatorInput {
  name: string;
}

/** Corps de renommage d’un opérateur. */
export interface UpdateOperatorInput {
  name: string;
}

// ---------------------------------------------------------------------------
// Cycles (PRD §6.5, §7)
// ---------------------------------------------------------------------------

/**
 * Limites de charge lors de la création d’un cycle — garde-fous performance et saisie.
 * Validées côté serveur (source de vérité) et reflétées dans l’UI Étiquettes.
 */
/** Quantité maximale par type de dispositif dans une charge. */
export const MAX_CYCLE_ITEM_QUANTITY = 200;
/** Nombre total maximal d’exemplaires dans une charge. */
export const MAX_CYCLE_TOTAL_DEVICES = 500;
/** Nombre maximal de lignes (types de dispositifs distincts) dans une charge. */
export const MAX_CYCLE_ITEM_LINES = 100;

/** Retourne la date du jour locale au format ISO `YYYY-MM-DD`. */
export function todayIsoDateLocal(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const local = new Date(now.getTime() - offset * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

/** Les 5 points de la checklist de conformité affichés à l’étape 3 (PRD §6.5). */
export const CONFORMITY_CHECKLIST_POINTS = [
  'Le cycle est terminé sans erreur.',
  'Le témoin « température » est correct (témoin de passage).',
  'Les témoins de variation de pression, de température et de temps sont corrects.',
  'Les sachets sont intacts (aucun sachet percé ou dessoudé).',
  'Les sachets sont secs (aucun sachet mouillé).',
] as const;

/** Ligne de charge saisie à la création d’un cycle. */
export interface CreateCycleItemInput {
  deviceId: number;
  /** Quantité d’exemplaires (> 0). */
  quantity: number;
}

/**
 * Signature stable d’une charge pour détecter un changement (PRD §7.6).
 * Ordre des lignes ignoré ; deviceId + quantité suffisent.
 */
export function chargeSignature(
  items: ReadonlyArray<{ deviceId: number; quantity: number }>,
): string {
  return [...items]
    .map((item) => `${item.deviceId}:${item.quantity}`)
    .sort()
    .join('|');
}

/**
 * Corps de création d’un cycle (assistant Étiquettes, PRD §6.5).
 * Le statut final est dérivé côté serveur :
 * - `mode: 'test'` → statut `test` ;
 * - sinon `checklistValidated: true` → `conforme` ;
 * - sinon → `non_conforme` (motif requis).
 */
export interface CreateCycleInput {
  /** Date du cycle au format ISO `YYYY-MM-DD`. */
  cycleDate: string;
  cycleNumber: number;
  sterilizerId: number;
  operatorId: number;
  /** `true` si la checklist des 5 points est validée (cycle conforme). */
  checklistValidated: boolean;
  /** Motif obligatoire si la checklist n’est pas validée (hors cycle de test). */
  nonconformityReason?: string;
  /** Composition de la charge ; vide pour un cycle de test. */
  items: CreateCycleItemInput[];
  /** Parcours raccourci cycle de test (Bowie-Dick / Hélix, PRD §7.5). */
  mode?: 'normal' | 'test';
}

/** Exemplaire stérilisé avec identifiant unique (PRD §7.1). */
export interface SterilizedInstance {
  id: number;
  sequenceNumber: number;
  uniqueId: string;
}

/** Ligne de charge figée d’un cycle enregistré. */
export interface CycleItem {
  id: number;
  deviceId: number;
  deviceNameFrozen: string;
  /** Catégorie figée — chaîne vide si le dispositif n’en avait pas. */
  deviceCategoryFrozen: string;
  dluDaysFrozen: number;
  /** Date limite d’utilisation figée (ISO `YYYY-MM-DD`). */
  dluDateFrozen: string;
  quantity: number;
  /** Exemplaires générés (vide si cycle non conforme ou test). */
  instances: SterilizedInstance[];
}

/** Cycle enregistré avec charge et métadonnées dénormalisées pour l’affichage. */
export interface Cycle {
  id: number;
  cycleDate: string;
  cycleNumber: number;
  sterilizerId: number;
  sterilizerName: string;
  sterilizerShortCode: string;
  operatorId: number;
  operatorName: string;
  status: CycleStatus;
  checklistValidated: boolean;
  nonconformityReason: string | null;
  items: CycleItem[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Corps de modification d’un cycle (PRD §7.6).
 * Même dérivation de statut que à la création ; si la charge change,
 * les identifiants sont recalculés (avertissement UI obligatoire).
 */
export interface UpdateCycleInput {
  /** Date du cycle au format ISO `YYYY-MM-DD`. */
  cycleDate: string;
  cycleNumber: number;
  sterilizerId: number;
  operatorId: number;
  /** `true` si la checklist des 5 points est validée (cycle conforme). */
  checklistValidated: boolean;
  /** Motif obligatoire si la checklist n’est pas validée (hors cycle de test). */
  nonconformityReason?: string;
  /** Composition de la charge ; vide pour un cycle de test. */
  items: CreateCycleItemInput[];
  /** Parcours cycle de test (Bowie-Dick / Hélix, PRD §7.5). */
  mode?: 'normal' | 'test';
}

/** Entrée de liste paginée des cycles (tableau de bord, PRD §6.1). */
export interface CycleListItem {
  id: number;
  cycleDate: string;
  cycleNumber: number;
  sterilizerId: number;
  sterilizerName: string;
  sterilizerShortCode: string;
  operatorId: number;
  operatorName: string;
  status: CycleStatus;
  /** Somme des quantités de la charge (0 pour un cycle de test). */
  deviceCount: number;
  /** Indique si au moins une pièce jointe est rattachée. */
  hasAttachments: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Réponse paginée de `GET /api/cycles`. */
export interface CycleListResponse {
  items: CycleListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** Filtres combinables de la liste des cycles. */
export interface CycleListFilters {
  /** Date de début incluse (`YYYY-MM-DD`). */
  dateFrom?: string;
  /** Date de fin incluse (`YYYY-MM-DD`). */
  dateTo?: string;
  sterilizerId?: number;
  operatorId?: number;
  status?: CycleStatus;
  cycleNumber?: number;
  /** Filtre sur un dispositif présent dans la charge (id catalogue). */
  deviceId?: number;
  /** Recherche textuelle sur le nom figé d’un dispositif de la charge. */
  device?: string;
  page?: number;
  pageSize?: number;
}

/** Statistiques du mois calendaire en cours (PRD §6.1, §7.5). */
export interface CurrentMonthStats {
  /**
   * Nombre d’exemplaires stérilisés ce mois (cycles conformes uniquement —
   * hors test et non conforme).
   */
  devicesSterilized: number;
  /** Nombre de cycles enregistrés ce mois (tous statuts). */
  cyclesCount: number;
  /** Mois calendaire utilisé pour les chiffres, format `YYYY-MM`. */
  month: string;
}

/**
 * Noms français des mois, index 0 = janvier.
 * Tableau fixe : le libellé ne dépend pas de l’horloge ni du fuseau.
 */
const CALENDAR_MONTHS_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const;

/** `YYYY-MM` avec un mois de 01 à 12, rien d’autre. */
const CALENDAR_MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * Nom français du mois, en minuscules et sans l’année.
 * N’accepte que `YYYY-MM`. Retourne `null` si le format est invalide.
 * Aucune date n’est construite : seul le texte du mois est lu.
 */
export function formatCalendarMonthFr(month: string): string | null {
  const match = CALENDAR_MONTH_PATTERN.exec(month);
  if (!match) {
    return null;
  }
  const monthIndex = Number(match[2]) - 1;
  return CALENDAR_MONTHS_FR[monthIndex] ?? null;
}

// ---------------------------------------------------------------------------
// Pièces jointes (PRD §6.1)
// ---------------------------------------------------------------------------

/** Taille maximale d’une pièce jointe (20 Mo). */
export const MAX_ATTACHMENT_SIZE_BYTES = 20 * 1024 * 1024;

/**
 * Taille max technique d’une archive d’import (2 Gio) — pas de limite métier plus basse pour l’instant.
 * Utilisée par le plugin multipart global pour `POST /api/import`.
 */
export const MAX_IMPORT_ARCHIVE_SIZE_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * Nombre maximal de fichiers par requête multipart.
 * Limite mémoire côté serveur (les uploads restent bufferisés jusqu’à validation).
 */
export const MAX_ATTACHMENT_FILES_PER_REQUEST = 10;

/** Réponse JSON de succès après restauration ZIP (`POST /api/import`). */
export interface ImportArchiveResponse {
  ok: true;
}

// ---------------------------------------------------------------------------
// Export documentaire de l’historique (post-M6)
// ---------------------------------------------------------------------------

/** Phase courante de la génération de l’archive documentaire. */
export type HistoryExportPhase =
  | 'listing'
  | 'reports'
  | 'attachments'
  | 'zipping'
  | 'ready'
  | 'failed';

/** État d’un job d’export historique (polling client). */
export type HistoryExportJobState = 'running' | 'ready' | 'failed';

/** Réponse de `POST /api/history-export` — démarrage du job. */
export interface HistoryExportStartResponse {
  jobId: string;
}

/**
 * Progression d’un job (`GET /api/history-export/:jobId`).
 * `current` / `total` portent sur la phase courante (ex. PDF générés / cycles).
 */
export interface HistoryExportJobStatus {
  jobId: string;
  status: HistoryExportJobState;
  phase: HistoryExportPhase;
  current: number;
  total: number;
  /** Message d’erreur FR si `status === 'failed'`. */
  error?: string;
  /** Nom de fichier proposé une fois `ready` (Content-Disposition). */
  filename?: string;
}

/** Types MIME acceptés pour les photos de tests / PDF. */
export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'application/pdf',
] as const;

export type AllowedAttachmentMimeType =
  (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

/** Métadonnées d’une pièce jointe rattachée à un cycle. */
export interface Attachment {
  id: number;
  cycleId: number;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

/**
 * Corps de `PATCH /attachments/:id` — renommage du stem uniquement.
 * L’extension d’origine est figée côté serveur (ne pas l’envoyer).
 */
export interface RenameAttachmentInput {
  /** Nouveau nom sans extension (ex. `photo-helix`, pas `photo-helix.png`). */
  stem: string;
}

// ---------------------------------------------------------------------------
// Dossiers de traçabilité patient (PRD §6.7, §8.3)
// ---------------------------------------------------------------------------

/**
 * Résultat d’autocomplete pour la sélection d’exemplaires stérilisés.
 * Jointures légères cycle / dispositif figé / stérilisateur.
 */
export interface SterilizedInstanceSearchHit {
  id: number;
  uniqueId: string;
  deviceNameFrozen: string;
  dluDateFrozen: string;
  cycleDate: string;
  cycleNumber: number;
  sterilizerShortCode: string;
}

/** Ligne d’exemplaire figée dans un dossier de traçabilité. */
export interface TraceabilityDossierItem {
  id: number;
  sterilizedInstanceId: number | null;
  uniqueIdFrozen: string;
  deviceNameFrozen: string;
  deviceCategoryFrozen: string;
  dluDateFrozen: string;
  cycleDateFrozen: string;
  cycleNumberFrozen: number;
  sterilizerNameFrozen: string;
  sterilizerShortCodeFrozen: string;
  operatorNameFrozen: string;
  cycleStatusFrozen: CycleStatus;
  sortOrder: number;
}

/** Dossier de traçabilité complet (détail + items). */
export interface TraceabilityDossier {
  id: number;
  dossierCode: string;
  patientLastName: string;
  patientFirstName: string;
  patientBirthDate: string;
  items: TraceabilityDossierItem[];
  createdAt: string;
  updatedAt: string;
}

/** Entrée de liste paginée des dossiers. */
export interface TraceabilityDossierListItem {
  id: number;
  dossierCode: string;
  patientLastName: string;
  patientFirstName: string;
  patientBirthDate: string;
  /** Nombre d’exemplaires inclus. */
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Réponse paginée de `GET /api/traceability-dossiers`. */
export interface TraceabilityDossierListResponse {
  items: TraceabilityDossierListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** Filtres de la liste des dossiers. */
export interface TraceabilityDossierListFilters {
  /** Recherche libre (code, nom, prénom). */
  q?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Corps de création d’un dossier (one-shot).
 * Les `uniqueIds` doivent exister dans `sterilized_instances`.
 */
export interface CreateTraceabilityDossierInput {
  patientLastName: string;
  patientFirstName: string;
  /** ISO `YYYY-MM-DD` — aucune règle métier supplémentaire. */
  patientBirthDate: string;
  /** Identifiants uniques des exemplaires à inclure (≥ 1, sans doublon). */
  uniqueIds: string[];
}

// ---------------------------------------------------------------------------
// Sauvegardes automatiques du poste
// Réglages dans config.json, hors de la base et hors du ZIP (R3).
// ---------------------------------------------------------------------------

/** Cause enregistrée quand une sauvegarde automatique n’aboutit pas. */
export type BackupErrorCode =
  | 'not_found'
  | 'access_denied'
  | 'disk_full'
  | 'invalid_archive'
  | 'in_progress'
  | 'unknown';

/** Issue de la dernière tentative. `null` : aucune tentative encore. */
export type BackupAttemptResult = 'success' | 'failed';

/** Bandeau du tableau de bord. Absent au premier lancement. */
export interface BackupAlert {
  reason: 'failed' | 'stale';
  message: string;
}

/**
 * Proposition de restauration sur un cabinet métier encore vide.
 * `filename` est un nom de fichier, jamais un chemin.
 */
export interface BackupRestoreOffer {
  filename: string;
  /** Date française tirée du nom, par exemple « 22/11/2026 à 09:07 ». */
  label: string;
}

/** État renvoyé par `GET /api/desktop/backup` et les routes qui le mettent à jour. */
export interface BackupStatus {
  enabled: boolean;
  /** Dossier effectif : réglage de l’utilisateur, sinon le dossier par défaut. */
  directory: string;
  /** Dossier choisi, ou `null` pour rester sur le dossier par défaut. */
  customDirectory: string | null;
  retainCount: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastResult: BackupAttemptResult | null;
  lastErrorCode: BackupErrorCode | null;
  lastErrorMessage: string | null;
  alert: BackupAlert | null;
  restoreOffer: BackupRestoreOffer | null;
}

/** Corps de `PUT /api/desktop/backup/settings`. Les deux champs sont facultatifs. */
export interface UpdateBackupSettingsInput {
  enabled?: boolean;
  retainCount?: number;
}

/** Réponse de `POST /api/desktop/backup/choose-folder`, état compris. */
export interface BackupChooseFolderResult extends BackupStatus {
  ok: boolean;
  cancelled: boolean;
  /** Présent dans le navigateur, où aucune boîte de choix n’existe. */
  message?: string;
}
