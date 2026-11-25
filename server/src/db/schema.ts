/**
 * Schéma PostgreSQL de l'application locale — source de vérité du modèle physique.
 *
 * Un poste = un cabinet. La table `users` ne porte que l'identité de ce cabinet
 * (`id`, `created_at`, `updated_at`). Chaque table métier porte `user_id`
 * (défense en profondeur sur les enfants) : les filtres des services restent
 * ceux du métier d'origine.
 *
 * Conventions :
 * - identifiants entiers auto-incrémentés via IDENTITY ;
 * - dates / horodatages en texte ISO 8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`) ;
 * - champs `*_frozen` : dénormalisation volontaire pour figer l'historique (PRD §9) ;
 * - unicités métier scopées par `user_id` (short_code, unique_id, dossier_code, settings).
 */

import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  integer,
  boolean,
  index,
  uniqueIndex,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core';

/**
 * Horodatage ISO 8601 UTC produit côté PostgreSQL.
 * Équivalent Postgres du `strftime` SQLite v1 — millisecondes sur 3 chiffres.
 */
const isoNow = sql`to_char((now() at time zone 'utc'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/**
 * Cabinet local.
 *
 * En usage normal une seule ligne est créée au premier démarrage, avec les
 * défauts SQL (identity et horodatages). Les tests d'isolation peuvent en
 * insérer une seconde : le hook HTTP retient toujours le plus petit `id`.
 */
export const users = pgTable('users', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  createdAt: text('created_at').notNull().default(isoNow),
  updatedAt: text('updated_at').notNull().default(isoNow),
});

/**
 * Catalogue des dispositifs médicaux réutilisables du cabinet.
 * `dlu_days` doit rester strictement positif (règle métier PRD §7.3).
 */
export const devices = pgTable(
  'devices',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    /** Catégorie informative facultative — `""` si absente (pas de NULL). */
    category: text('category').notNull(),
    /** Durée de validité après stérilisation, en jours (> 0). */
    dluDays: integer('dlu_days').notNull(),
    archived: boolean('archived').notNull().default(false),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('devices_user_id_idx').on(table.userId),
    uniqueIndex('devices_user_id_id_uidx').on(table.userId, table.id),
    index('devices_archived_name_idx').on(table.archived, table.name),
    check('devices_dlu_days_positive', sql`${table.dluDays} > 0`),
  ],
);

/**
 * Stérilisateurs (autoclaves) du cabinet.
 * `short_code` unique par user (S01, S02…) — entre dans l'identifiant des exemplaires.
 */
export const sterilizers = pgTable(
  'sterilizers',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    /** Code court du type « S01 », attribué automatiquement à la création. */
    shortCode: text('short_code').notNull(),
    /** Dernier numéro de cycle validé ; ≥ 0. */
    currentCycleNumber: integer('current_cycle_number').notNull().default(0),
    archived: boolean('archived').notNull().default(false),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('sterilizers_user_id_idx').on(table.userId),
    uniqueIndex('sterilizers_user_id_id_uidx').on(table.userId, table.id),
    uniqueIndex('sterilizers_user_short_code_uidx').on(table.userId, table.shortCode),
    check(
      'sterilizers_current_cycle_number_nonneg',
      sql`${table.currentCycleNumber} >= 0`,
    ),
  ],
);

/** Opérateurs autorisés à enregistrer des cycles. */
export const operators = pgTable(
  'operators',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    archived: boolean('archived').notNull().default(false),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('operators_user_id_idx').on(table.userId),
    uniqueIndex('operators_user_id_id_uidx').on(table.userId, table.id),
  ],
);

/**
 * Cycles de stérilisation enregistrés.
 * Statut : conforme | non_conforme | test (PRD §7).
 */
export const cycles = pgTable(
  'cycles',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    /** Date du cycle (ISO date ou datetime selon saisie). */
    cycleDate: text('cycle_date').notNull(),
    cycleNumber: integer('cycle_number').notNull(),
    sterilizerId: integer('sterilizer_id').notNull(),
    operatorId: integer('operator_id').notNull(),
    /** conforme | non_conforme | test */
    status: text('status').notNull(),
    checklistValidated: boolean('checklist_validated').notNull().default(false),
    /** Motif obligatoire si statut non_conforme. */
    nonconformityReason: text('nonconformity_reason'),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('cycles_user_id_idx').on(table.userId),
    uniqueIndex('cycles_user_id_id_uidx').on(table.userId, table.id),
    foreignKey({
      name: 'cycles_user_sterilizer_fk',
      columns: [table.userId, table.sterilizerId],
      foreignColumns: [sterilizers.userId, sterilizers.id],
    }),
    foreignKey({
      name: 'cycles_user_operator_fk',
      columns: [table.userId, table.operatorId],
      foreignColumns: [operators.userId, operators.id],
    }),
    index('cycles_cycle_date_idx').on(table.cycleDate),
    index('cycles_status_idx').on(table.status),
    index('cycles_sterilizer_id_idx').on(table.sterilizerId),
    check(
      'cycles_status_valid',
      sql`${table.status} IN ('conforme', 'non_conforme', 'test')`,
    ),
  ],
);

/**
 * Ligne de charge d'un cycle : un type de dispositif avec quantité et données figées.
 * Suppression en cascade si le cycle parent est effacé.
 */
export const cycleItems = pgTable(
  'cycle_items',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    cycleId: integer('cycle_id').notNull(),
    deviceId: integer('device_id').notNull(),
    /** Nom figé au moment du cycle — ne jamais recalculer depuis le catalogue. */
    deviceNameFrozen: text('device_name_frozen').notNull(),
    deviceCategoryFrozen: text('device_category_frozen').notNull(),
    dluDaysFrozen: integer('dlu_days_frozen').notNull(),
    /** Date limite d'utilisation calculée et figée (cycle_date + dlu_days). */
    dluDateFrozen: text('dlu_date_frozen').notNull(),
    /** Quantité d'exemplaires (> 0). */
    quantity: integer('quantity').notNull(),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('cycle_items_user_id_idx').on(table.userId),
    uniqueIndex('cycle_items_user_id_id_uidx').on(table.userId, table.id),
    foreignKey({
      name: 'cycle_items_user_cycle_fk',
      columns: [table.userId, table.cycleId],
      foreignColumns: [cycles.userId, cycles.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'cycle_items_user_device_fk',
      columns: [table.userId, table.deviceId],
      foreignColumns: [devices.userId, devices.id],
    }),
    check('cycle_items_quantity_positive', sql`${table.quantity} > 0`),
  ],
);

/**
 * Exemplaire stérilisé étiquetable : un identifiant unique par unité.
 * Format attendu : AAAAMMJJ-SXX-CCC-NN (PRD §7.1) — unique par user.
 */
export const sterilizedInstances = pgTable(
  'sterilized_instances',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    cycleItemId: integer('cycle_item_id').notNull(),
    /** Séquence globale au sein du cycle (redémarre à 1 à chaque cycle). */
    sequenceNumber: integer('sequence_number').notNull(),
    uniqueId: text('unique_id').notNull(),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('sterilized_instances_user_id_idx').on(table.userId),
    uniqueIndex('sterilized_instances_user_id_id_uidx').on(
      table.userId,
      table.id,
    ),
    foreignKey({
      name: 'sterilized_instances_user_cycle_item_fk',
      columns: [table.userId, table.cycleItemId],
      foreignColumns: [cycleItems.userId, cycleItems.id],
    }).onDelete('cascade'),
    uniqueIndex('sterilized_instances_user_unique_id_uidx').on(
      table.userId,
      table.uniqueId,
    ),
  ],
);

/**
 * Métadonnées des pièces jointes (photos de tests, PDF…).
 * `stored_path` = clé objet ADR 012
 * `users/{userId}/cycles/{cycleId}/attachments/{attachmentId}/{safeFilename}`
 * (le chemin relatif legacy `cycleId/fichier` n’est plus écrit au T2).
 * `content_sha256` = empreinte SHA-256 du binaire (hex minuscule, 64 chars) — interne serveur.
 */
export const attachments = pgTable(
  'attachments',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    cycleId: integer('cycle_id').notNull(),
    originalFilename: text('original_filename').notNull(),
    storedPath: text('stored_path').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    contentSha256: text('content_sha256').notNull(),
    createdAt: text('created_at').notNull().default(isoNow),
  },
  (table) => [
    index('attachments_user_id_idx').on(table.userId),
    foreignKey({
      name: 'attachments_user_cycle_fk',
      columns: [table.userId, table.cycleId],
      foreignColumns: [cycles.userId, cycles.id],
    }).onDelete('cascade'),
  ],
);

/**
 * Paramètres applicatifs — une ligne par user (1 user = 1 cabinet).
 *
 * Deux familles de champs :
 * - étiquettes : dimensions (garde-fous orientation-agnostiques
 *   petit côté 20–100 mm, grand côté 30–150 mm) + type de code ;
 * - préférences UI : derniers opérateur/stérilisateur du wizard (normal vs test),
 *   cases « Afficher les archivés », et ordre personnalisé des dispositifs
 *   (`device_order_ids` JSON).
 */
export const settings = pgTable(
  'settings',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    labelWidthMm: integer('label_width_mm').notNull().default(32),
    labelHeightMm: integer('label_height_mm').notNull().default(57),
    /** Type de code encodant l'identifiant unique — défaut QR (PRD §6.6). */
    labelCodeType: text('label_code_type').notNull().default('qr'),
    /**
     * Dernier opérateur sélectionné en étape 1 du wizard — cycle normal.
     * Nullable : pas encore de choix, ou mémoire effacée. Pas de FK (entité
     * éventuellement archivée depuis — le client ignore silencieusement).
     */
    lastNormalOperatorId: integer('last_normal_operator_id'),
    /** Dernier stérilisateur — cycle normal. */
    lastNormalSterilizerId: integer('last_normal_sterilizer_id'),
    /** Dernier opérateur — cycle de test (mémoire distincte du parcours normal). */
    lastTestOperatorId: integer('last_test_operator_id'),
    /** Dernier stérilisateur — cycle de test. */
    lastTestSterilizerId: integer('last_test_sterilizer_id'),
    /** Préférence liste Dispositifs : afficher les lignes archivées. */
    showArchivedDevices: boolean('show_archived_devices').notNull().default(false),
    /** Préférence liste Opérateurs : afficher les lignes archivées. */
    showArchivedOperators: boolean('show_archived_operators').notNull().default(false),
    /** Préférence liste Stérilisateurs : afficher les lignes archivées. */
    showArchivedSterilizers: boolean('show_archived_sterilizers').notNull().default(false),
    /**
     * Ordre personnalisé du catalogue Dispositifs — JSON tableau d'ids
     * (ex. `[3,1,2]`). Chaîne vide / `[]` = pas d'ordre custom (fallback A→Z).
     */
    deviceOrderIds: text('device_order_ids').notNull().default('[]'),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex('settings_user_id_uidx').on(table.userId),
    // Orientation-agnostique : petit côté ∈ [20, 100], grand côté ∈ [30, 150].
    check(
      'settings_label_short_side_range',
      sql`least(${table.labelWidthMm}, ${table.labelHeightMm}) >= 20 AND least(${table.labelWidthMm}, ${table.labelHeightMm}) <= 100`,
    ),
    check(
      'settings_label_long_side_range',
      sql`greatest(${table.labelWidthMm}, ${table.labelHeightMm}) >= 30 AND greatest(${table.labelWidthMm}, ${table.labelHeightMm}) <= 150`,
    ),
    check(
      'settings_label_code_type_valid',
      sql`${table.labelCodeType} IN ('qr', 'datamatrix', 'code128')`,
    ),
  ],
);

/**
 * Dossier de traçabilité patient (extension post-M6).
 * Identité saisie à la génération ; code `DT-AAAAMMJJ-NNN` unique par user.
 * Pas de fiche patient : chaque dossier est autonome.
 */
export const traceabilityDossiers = pgTable(
  'traceability_dossiers',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    /** Identifiant métier unique, ex. `DT-20260804-001`. */
    dossierCode: text('dossier_code').notNull(),
    patientLastName: text('patient_last_name').notNull(),
    patientFirstName: text('patient_first_name').notNull(),
    /** Date de naissance ISO `YYYY-MM-DD` (saisie libre, sans règle métier). */
    patientBirthDate: text('patient_birth_date').notNull(),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('traceability_dossiers_user_id_idx').on(table.userId),
    uniqueIndex('traceability_dossiers_user_id_id_uidx').on(
      table.userId,
      table.id,
    ),
    uniqueIndex('traceability_dossiers_user_code_uidx').on(
      table.userId,
      table.dossierCode,
    ),
    index('traceability_dossiers_created_at_idx').on(table.createdAt),
    index('traceability_dossiers_patient_name_idx').on(
      table.patientLastName,
      table.patientFirstName,
    ),
  ],
);

/**
 * Exemplaire inclus dans un dossier — données figées à la création.
 * Le PDF est toujours reconstruit depuis ces colonnes (jamais depuis le cycle live).
 * `sterilized_instance_id` est un lien souple (SET NULL si l'exemplaire disparaît).
 */
export const traceabilityDossierItems = pgTable(
  'traceability_dossier_items',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    dossierId: integer('dossier_id').notNull(),
    /**
     * Lien optionnel vers l'exemplaire source (peut devenir NULL).
     * FK simple (pas composite) : un SET NULL composite nullifierait aussi
     * `user_id` (NOT NULL) à la suppression de l'exemplaire.
     */
    sterilizedInstanceId: integer('sterilized_instance_id').references(
      () => sterilizedInstances.id,
      { onDelete: 'set null' },
    ),
    uniqueIdFrozen: text('unique_id_frozen').notNull(),
    deviceNameFrozen: text('device_name_frozen').notNull(),
    deviceCategoryFrozen: text('device_category_frozen').notNull(),
    dluDateFrozen: text('dlu_date_frozen').notNull(),
    cycleDateFrozen: text('cycle_date_frozen').notNull(),
    cycleNumberFrozen: integer('cycle_number_frozen').notNull(),
    sterilizerNameFrozen: text('sterilizer_name_frozen').notNull(),
    sterilizerShortCodeFrozen: text('sterilizer_short_code_frozen').notNull(),
    operatorNameFrozen: text('operator_name_frozen').notNull(),
    cycleStatusFrozen: text('cycle_status_frozen').notNull(),
    /** Ordre d'affichage PDF (chronologique par date de cycle à la création). */
    sortOrder: integer('sort_order').notNull(),
    createdAt: text('created_at').notNull().default(isoNow),
    updatedAt: text('updated_at').notNull().default(isoNow),
  },
  (table) => [
    index('traceability_dossier_items_user_id_idx').on(table.userId),
    foreignKey({
      name: 'traceability_dossier_items_user_dossier_fk',
      columns: [table.userId, table.dossierId],
      foreignColumns: [traceabilityDossiers.userId, traceabilityDossiers.id],
    }).onDelete('cascade'),
    index('traceability_dossier_items_dossier_id_idx').on(table.dossierId),
    uniqueIndex('traceability_dossier_items_dossier_uid_uidx').on(
      table.dossierId,
      table.uniqueIdFrozen,
    ),
    check(
      'traceability_dossier_items_sort_order_nonneg',
      sql`${table.sortOrder} >= 0`,
    ),
  ],
);

/** Tables métier exportables (ordre d'import respectant les FK). `users` exclu. */
export const EXPORT_TABLE_ORDER = [
  'devices',
  'sterilizers',
  'operators',
  'settings',
  'cycles',
  'cycle_items',
  'sterilized_instances',
  'attachments',
  'traceability_dossiers',
  'traceability_dossier_items',
] as const;

/** Union pratique des tables pour typage Drizzle. */
export const schema = {
  users,
  devices,
  sterilizers,
  operators,
  cycles,
  cycleItems,
  sterilizedInstances,
  attachments,
  settings,
  traceabilityDossiers,
  traceabilityDossierItems,
};
