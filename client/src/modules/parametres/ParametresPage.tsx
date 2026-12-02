/**
 * Page Paramètres — dimensions d’étiquettes, type de code, sauvegarde,
 * restauration et export documentaire de l’historique (PRD §6.6).
 *
 * - Édition largeur / hauteur (mm) avec garde-fous orientation-agnostiques
 *   (petit côté 20–100, grand côté 30–150) ;
 * - Bouton « Pivoter » : inverse largeur ↔ hauteur (paysage / portrait) ;
 * - Choix du type de symbologie (QR, Data Matrix, Code 128) ;
 * - Aperçu visuel aux proportions réelles avec PNG réel du code ;
 * - Sauvegarde Stério : ZIP technique (base + pièces jointes) ;
 * - Restauration Stério : remplacement total depuis une archive ;
 * - Export de l’historique : ZIP documentaire (PDF + PJ + index) avec jauge.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { Settings } from 'lucide-react';
import {
  LABEL_CODE_TYPE_LABELS,
  LABEL_CODE_TYPES,
  LABEL_DEFAULT_CODE_TYPE,
  LABEL_DEFAULT_HEIGHT_MM,
  LABEL_DEFAULT_WIDTH_MM,
  LABEL_MIN_SHORT_SIDE_MM,
  LABEL_SIDE_ABSOLUTE_MAX_MM,
  LABEL_SIDE_ABSOLUTE_MIN_MM,
  validateLabelDimensionsMm,
  type HistoryExportJobStatus,
  type LabelCodeType,
  type LabelLayout,
  type LabelLayoutBlock,
  type LabelLayoutBlockId,
} from '@sterio/shared';

import { downloadExportArchive } from '../../api/export';
import {
  historyExportPhaseLabel,
  historyExportProgressPercent,
  runHistoryExport,
} from '../../api/history-export';
import { restoreFromArchive } from '../../api/import';
import {
  fetchLabelLayout,
  fetchSettings,
  labelCodePreviewUrl,
  updateSettings,
} from '../../api/settings';
import { Button } from '../../components/Button';
import { InfoHint } from '../../components/InfoHint';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { parseStrictInteger } from '../../utils/validation';
import pageStyles from '../page.module.css';
import { AboutSection } from './AboutSection';
import { BackupSection } from './BackupSection';
import styles from './ParametresPage.module.css';

/** Échelle d’affichage de l’aperçu : pixels par millimètre (écran). */
const PREVIEW_PX_PER_MM = 3.2;
/**
 * Secondes d’affichage de la modale de succès avant rechargement.
 * Assez long pour lire le message ; la modale disparaît avec le reload.
 */
const RESTORE_SUCCESS_RELOAD_SECONDS = 3;
/** Plafond de largeur d’aperçu pour rester lisible sur petits écrans. */
const PREVIEW_MAX_WIDTH_PX = 220;

/**
 * Calcule les dimensions CSS de l’aperçu en conservant les proportions mm.
 */
function previewSize(widthMm: number, heightMm: number): {
  width: number;
  height: number;
} {
  const safeW = Math.max(widthMm, LABEL_MIN_SHORT_SIDE_MM);
  const safeH = Math.max(heightMm, LABEL_MIN_SHORT_SIDE_MM);
  let width = safeW * PREVIEW_PX_PER_MM;
  let height = safeH * PREVIEW_PX_PER_MM;
  if (width > PREVIEW_MAX_WIDTH_PX) {
    const scale = PREVIEW_MAX_WIDTH_PX / width;
    width *= scale;
    height *= scale;
  }
  return { width, height };
}

/**
 * Classe visuelle d’un bloc texte. Le symbole reste l’image PNG, pas un bloc texte.
 */
function previewBlockClass(id: LabelLayoutBlockId): string | null {
  switch (id) {
    case 'uniqueId':
      return styles.previewId;
    case 'deviceName':
      return styles.previewName;
    case 'dlu':
      return styles.previewDlu;
    case 'cycleNumber':
    case 'sterilizer':
    case 'sterilizedOn':
      return styles.previewMeta;
    case 'code':
      return null;
  }
}

/**
 * Affiche les lignes calculées par le serveur, seulement si elles sont
 * dessinées et qu’elles tiennent dans l’étiquette.
 */
function PreviewLayoutText({ block }: { block: LabelLayoutBlock }) {
  if (!block.visible || !block.insidePage) {
    return null;
  }
  const className = previewBlockClass(block.id);
  if (!className) {
    return null;
  }
  return (
    <div className={className}>
      {block.lines.map((line, index) => (
        <span key={`${block.id}-${index}`}>
          {index > 0 ? <br /> : null}
          {line}
        </span>
      ))}
    </div>
  );
}

/**
 * Construit l’URL de l’aperçu PNG avec éventuel cache-bust après enregistrement.
 */
function buildPreviewSrc(type: LabelCodeType, cacheBust: number): string {
  const base = labelCodePreviewUrl(type);
  return cacheBust > 0 ? `${base}&t=${cacheBust}` : base;
}

/**
 * Module Paramètres : dimensions d’étiquette, sauvegarde, restauration,
 * export documentaire de l’historique.
 */
export function ParametresPage() {
  const [widthStr, setWidthStr] = useState(String(LABEL_DEFAULT_WIDTH_MM));
  const [heightStr, setHeightStr] = useState(String(LABEL_DEFAULT_HEIGHT_MM));
  const [savedWidth, setSavedWidth] = useState(LABEL_DEFAULT_WIDTH_MM);
  const [savedHeight, setSavedHeight] = useState(LABEL_DEFAULT_HEIGHT_MM);
  const [codeType, setCodeType] = useState<LabelCodeType>(LABEL_DEFAULT_CODE_TYPE);
  const [savedCodeType, setSavedCodeType] =
    useState<LabelCodeType>(LABEL_DEFAULT_CODE_TYPE);
  const [previewCacheBust, setPreviewCacheBust] = useState(0);
  /** Dernière mise en page reçue. `null` tant que le premier calcul n’a pas abouti. */
  const [labelLayout, setLabelLayout] = useState<LabelLayout | null>(null);
  const [previewLayoutError, setPreviewLayoutError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [archiveFile, setArchiveFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  /** Message de succès : ouvre la modale visible avant le rechargement. */
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  /** Compte à rebours (s) avant `location.reload` ; `null` si inactif. */
  const [restoreReloadInSec, setRestoreReloadInSec] = useState<number | null>(
    null,
  );
  const [confirmRestore, setConfirmRestore] = useState(false);
  const archiveInputRef = useRef<HTMLInputElement>(null);

  /** Export documentaire : modale ouverte + progression serveur. */
  const [historyExportOpen, setHistoryExportOpen] = useState(false);
  const [historyExporting, setHistoryExporting] = useState(false);
  const [historyExportStatus, setHistoryExportStatus] =
    useState<HistoryExportJobStatus | null>(null);
  const [historyExportError, setHistoryExportError] = useState<string | null>(
    null,
  );
  const [historyExportSuccess, setHistoryExportSuccess] = useState<
    string | null
  >(null);

  /**
   * Après restauration OK : décompte visible puis rechargement complet de l’UI
   * (nouvelle base SQLite, caches React invalidés).
   */
  useEffect(() => {
    if (restoreReloadInSec === null) {
      return;
    }
    if (restoreReloadInSec <= 0) {
      window.location.reload();
      return;
    }
    const timer = window.setTimeout(() => {
      setRestoreReloadInSec((prev) =>
        prev === null ? null : Math.max(0, prev - 1),
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [restoreReloadInSec]);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const settings = await fetchSettings();
      setWidthStr(String(settings.labelWidthMm));
      setHeightStr(String(settings.labelHeightMm));
      setSavedWidth(settings.labelWidthMm);
      setSavedHeight(settings.labelHeightMm);
      setCodeType(settings.labelCodeType);
      setSavedCodeType(settings.labelCodeType);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les paramètres.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  // Aperçu piloté par la saisie courante (même invalide → clamp pour l’affichage).
  const widthParsed = parseStrictInteger(widthStr);
  const heightParsed = parseStrictInteger(heightStr);
  const previewWidthMm =
    widthParsed.ok && widthParsed.value > 0
      ? widthParsed.value
      : savedWidth;
  const previewHeightMm =
    heightParsed.ok && heightParsed.value > 0
      ? heightParsed.value
      : savedHeight;
  const { width: previewW, height: previewH } = previewSize(
    previewWidthMm,
    previewHeightMm,
  );

  const draftCodeType = codeType;
  const isBarCode = draftCodeType === 'code128';
  const previewCodeLabel = LABEL_CODE_TYPE_LABELS[draftCodeType];

  // La mise en page attend la fin de la frappe : une requête par taille stable, pas par caractère.
  useEffect(() => {
    if (!validateLabelDimensionsMm(previewWidthMm, previewHeightMm).ok) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchLabelLayout(
        previewWidthMm,
        previewHeightMm,
        draftCodeType,
        controller.signal,
      )
        .then((layout) => {
          if (controller.signal.aborted) {
            return;
          }
          setLabelLayout(layout);
          setPreviewLayoutError(null);
        })
        .catch(() => {
          if (controller.signal.aborted) {
            return;
          }
          setPreviewLayoutError('Impossible de calculer l’aperçu.');
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [previewWidthMm, previewHeightMm, draftCodeType]);

  /** Navigation clavier (flèches) dans le groupe radio des types de code. */
  const handleCodeTypeKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    const { key } = event;
    if (
      key !== 'ArrowRight' &&
      key !== 'ArrowDown' &&
      key !== 'ArrowLeft' &&
      key !== 'ArrowUp'
    ) {
      return;
    }

    event.preventDefault();
    const delta = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
    const nextIndex =
      (currentIndex + delta + LABEL_CODE_TYPES.length) % LABEL_CODE_TYPES.length;
    const nextType = LABEL_CODE_TYPES[nextIndex]!;
    setCodeType(nextType);
    setSuccess(null);
  };

  const handleSave = async () => {
    setError(null);
    setSuccess(null);

    const w = parseStrictInteger(widthStr);
    const h = parseStrictInteger(heightStr);
    if (!w.ok) {
      setError('La largeur doit être un nombre entier.');
      return;
    }
    if (!h.ok) {
      setError('La hauteur doit être un nombre entier.');
      return;
    }
    if (w.value < LABEL_SIDE_ABSOLUTE_MIN_MM) {
      setError(
        `La largeur doit être d’au moins ${LABEL_SIDE_ABSOLUTE_MIN_MM} mm.`,
      );
      return;
    }
    if (w.value > LABEL_SIDE_ABSOLUTE_MAX_MM) {
      setError(
        `La largeur ne peut pas dépasser ${LABEL_SIDE_ABSOLUTE_MAX_MM} mm.`,
      );
      return;
    }
    if (h.value < LABEL_SIDE_ABSOLUTE_MIN_MM) {
      setError(
        `La hauteur doit être d’au moins ${LABEL_SIDE_ABSOLUTE_MIN_MM} mm.`,
      );
      return;
    }
    if (h.value > LABEL_SIDE_ABSOLUTE_MAX_MM) {
      setError(
        `La hauteur ne peut pas dépasser ${LABEL_SIDE_ABSOLUTE_MAX_MM} mm.`,
      );
      return;
    }
    const dimsCheck = validateLabelDimensionsMm(w.value, h.value);
    if (!dimsCheck.ok) {
      setError(dimsCheck.message);
      return;
    }

    setSaving(true);
    try {
      const updated = await updateSettings({
        labelWidthMm: w.value,
        labelHeightMm: h.value,
        labelCodeType: codeType,
      });
      setSavedWidth(updated.labelWidthMm);
      setSavedHeight(updated.labelHeightMm);
      setSavedCodeType(updated.labelCodeType);
      setCodeType(updated.labelCodeType);
      setWidthStr(String(updated.labelWidthMm));
      setHeightStr(String(updated.labelHeightMm));
      setPreviewCacheBust(Date.now());
      setSuccess('Paramètres enregistrés. Les prochains PDF s’y adapteront.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer les paramètres.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setWidthStr(String(savedWidth));
    setHeightStr(String(savedHeight));
    setCodeType(savedCodeType);
    setError(null);
    setSuccess(null);
  };

  /**
   * Pivote l’étiquette en mode paysage / portrait : inverse largeur et hauteur
   * en place dans le brouillon. Pas d’appel API — l’utilisateur enregistre ensuite.
   * Les garde-fous orientation-agnostiques acceptent 20×30 comme 30×20.
   */
  const handleRotate = () => {
    setWidthStr(heightStr);
    setHeightStr(widthStr);
    setSuccess(null);
  };

  const handleExport = async () => {
    setExportError(null);
    setExportSuccess(null);
    setExporting(true);
    try {
      await downloadExportArchive();
      setExportSuccess(
        'Archive enregistrée. Conservez-la pour la traçabilité réglementaire.',
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Impossible de générer l’archive de sauvegarde.',
      );
    } finally {
      setExporting(false);
    }
  };

  /**
   * Lance l’export documentaire : modale et jauge jusqu’à l’enregistrement.
   * La modale n’est pas fermable pendant la génération (évite une UX confuse).
   */
  const handleHistoryExport = async () => {
    setHistoryExportError(null);
    setHistoryExportSuccess(null);
    setHistoryExportStatus(null);
    setHistoryExportOpen(true);
    setHistoryExporting(true);
    try {
      await runHistoryExport({
        onProgress: (status) => setHistoryExportStatus(status),
      });
      setHistoryExportSuccess(
        'Archive documentaire enregistrée. Conservez-la hors Stério si besoin.',
      );
      setHistoryExportOpen(false);
    } catch (err) {
      setHistoryExportError(
        err instanceof Error
          ? err.message
          : 'Impossible de générer l’archive documentaire.',
      );
      setHistoryExportOpen(false);
    } finally {
      setHistoryExporting(false);
    }
  };

  /** Sélection d’une archive ZIP locale (un seul fichier). */
  const handleArchiveSelect = (fileList: FileList | null) => {
    setImportError(null);
    setImportSuccess(null);
    const file = fileList?.[0] ?? null;
    setArchiveFile(file);
    if (archiveInputRef.current) {
      archiveInputRef.current.value = '';
    }
  };

  /** Ouvre la modale de confirmation avant restauration destructive. */
  const handleOpenRestoreConfirm = () => {
    if (!archiveFile || importing || restoreReloadInSec !== null) return;
    setImportError(null);
    setImportSuccess(null);
    setConfirmRestore(true);
  };

  /**
   * Restaure l’archive après confirmation.
   * Succès → modale bien visible + compte à rebours, puis reload.
   */
  const handleConfirmRestore = async () => {
    if (!archiveFile) return;
    setImportError(null);
    setImportSuccess(null);
    setRestoreReloadInSec(null);
    setImporting(true);
    try {
      await restoreFromArchive(archiveFile);
      setConfirmRestore(false);
      setImportSuccess(
        'Sauvegarde restaurée. L’application utilise désormais les données importées.',
      );
      setRestoreReloadInSec(RESTORE_SUCCESS_RELOAD_SECONDS);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Impossible de restaurer la sauvegarde.',
      );
      setConfirmRestore(false);
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className={pageStyles.page}>
      <PageHeader
        icon={Settings}
        title="Paramètres"
        subtitle="Réglez les étiquettes, sauvegardez ou restaurez Stério, et exportez l’historique."
      />

      <Card
        title="Configuration des étiquettes"
        actions={
          loading ? undefined : (
            <>
              <Button
                onClick={() => void handleSave()}
                disabled={saving}
              >
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
              <Button
                variant="secondary"
                onClick={handleCancel}
                disabled={saving}
              >
                Annuler
              </Button>
            </>
          )
        }
      >
        {loading ? (
          <p className={pageStyles.placeholder}>Chargement…</p>
        ) : (
          <div className={styles.labelsGrid}>
            <div className={styles.labelsForm}>
              <div className={styles.formColumn}>
                <h3 className={styles.sectionTitle}>Dimensions</h3>
                <p className={styles.hint}>
                  Dimensions minimales 20×30&nbsp;mm.
                </p>
                <div className={styles.dimRow}>
                  <Input
                    label="Largeur (mm)"
                    type="number"
                    inputMode="numeric"
                    min={LABEL_SIDE_ABSOLUTE_MIN_MM}
                    max={LABEL_SIDE_ABSOLUTE_MAX_MM}
                    step={1}
                    value={widthStr}
                    onChange={(e) => {
                      setWidthStr(e.target.value);
                      setSuccess(null);
                    }}
                  />
                  <Input
                    label="Hauteur (mm)"
                    type="number"
                    inputMode="numeric"
                    min={LABEL_SIDE_ABSOLUTE_MIN_MM}
                    max={LABEL_SIDE_ABSOLUTE_MAX_MM}
                    step={1}
                    value={heightStr}
                    onChange={(e) => {
                      setHeightStr(e.target.value);
                      setSuccess(null);
                    }}
                  />
                </div>
                <div className={styles.actions}>
                  <Button
                    variant="secondary"
                    onClick={handleRotate}
                    aria-label="Pivoter l’étiquette (inverser largeur et hauteur)"
                  >
                    Pivoter
                  </Button>
                </div>
              </div>

              <div className={styles.formColumn}>
                <h3 className={styles.sectionTitle}>Type de code</h3>
                <p className={styles.hint}>
                  Choisissez le type de code imprimé sur chaque étiquette.
                  L’aperçu se met à jour tout de suite.
                </p>
                <div
                  className={styles.codeTypeGroup}
                  role="radiogroup"
                  aria-label="Type de code sur l’étiquette"
                >
                  {LABEL_CODE_TYPES.map((type, index) => {
                    const selected = codeType === type;
                    return (
                      <Button
                        key={type}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        variant={selected ? 'primary' : 'secondary'}
                        className={styles.codeTypeOption}
                        onClick={() => {
                          setCodeType(type);
                          setSuccess(null);
                        }}
                        onKeyDown={(event) =>
                          handleCodeTypeKeyDown(event, index)
                        }
                      >
                        {LABEL_CODE_TYPE_LABELS[type]}
                      </Button>
                    );
                  })}
                </div>
              </div>

              {error ? (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              ) : null}
              {success ? (
                <p className={styles.success} role="status">
                  {success}
                </p>
              ) : null}
            </div>

            <div className={styles.labelsPreview}>
              <div className={styles.previewTitleRow}>
                <h3 className={styles.sectionTitle}>Aperçu</h3>
                <InfoHint label="Informations sur l’aperçu des étiquettes">
                  {
                    'Si la taille d’étiquette est réduite, certaines informations ne s’afficheront pas dessus. L’étiquette affiche toujours au minimum le code (QR Code, Data Matrix ou Code 128), l’identifiant unique (qui contient la date et le numéro de cycle), le nom du dispositif et la DLU.'
                  }
                </InfoHint>
              </div>
              {previewLayoutError ? (
                <p className={styles.error} role="alert">
                  {previewLayoutError}
                </p>
              ) : null}
              <div className={styles.previewStage} aria-live="polite">
                {/*
                  Miroir simplifié de server/src/pdf/labels.ts (drawLabelPage) :
                  code centré (carré ou bande) → id centré → nom / DLU / cycle / stérilisateur / date à gauche.
                */}
                <div
                  className={styles.previewLabel}
                  style={
                    {
                      width: previewW,
                      height: previewH,
                      ['--preview-w']: `${previewW}px`,
                      ['--preview-h']: `${previewH}px`,
                    } as CSSProperties
                  }
                  role="img"
                  aria-label={`Aperçu ${previewWidthMm} par ${previewHeightMm} millimètres, ${previewCodeLabel}`}
                >
                  <img
                    src={buildPreviewSrc(draftCodeType, previewCacheBust)}
                    alt=""
                    className={
                      isBarCode ? styles.previewCodeBar : styles.previewCodeSquare
                    }
                    aria-label={`Aperçu ${previewCodeLabel}`}
                  />
                  {labelLayout ? (
                    labelLayout.blocks.map((block) => (
                      <PreviewLayoutText key={block.id} block={block} />
                    ))
                  ) : (
                    <>
                      {/* ZWSP après chaque tiret : wrap propre de l’identifiant. */}
                      <div className={styles.previewId}>
                        20260729-&#8203;S01-&#8203;158-&#8203;01
                      </div>
                      <div className={styles.previewName}>Pince mosquito</div>
                      <div className={styles.previewDlu}>DLU 27/10/2026</div>
                      <div className={styles.previewMeta}>Cycle n° 158</div>
                      <div className={styles.previewMeta}>Autoclave 1</div>
                      <div className={styles.previewMeta}>Stérilisé le 29/07/2026</div>
                    </>
                  )}
                </div>
              </div>
              <p className={styles.previewCaption}>
                Aperçu à l’échelle ({previewWidthMm}&nbsp;×&nbsp;{previewHeightMm}
                &nbsp;mm) — {previewCodeLabel}, contenu d’exemple.
              </p>
            </div>
          </div>
        )}
      </Card>

      <Card title="Sauvegarde Stério">
        <div className={styles.exportBlock}>
          <p className={styles.hint}>
            Enregistrez une archive complète (données et pièces jointes) pour
            la conserver en toute sécurité ou restaurer Stério plus tard.
          </p>
          {exportError ? (
            <p className={styles.error} role="alert">
              {exportError}
            </p>
          ) : null}
          {exportSuccess ? (
            <p className={styles.success} role="status">
              {exportSuccess}
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button onClick={() => void handleExport()} disabled={exporting}>
              {exporting ? 'Préparation…' : 'Enregistrer la sauvegarde'}
            </Button>
          </div>
        </div>
      </Card>

      <BackupSection />

      <Card title="Restauration Stério">
        <div className={styles.exportBlock}>
          <p className={styles.hint}>
            Remettez Stério dans l’état d’une sauvegarde précédente. Attention :
            les données actuelles seront entièrement remplacées.
          </p>
          <input
            ref={archiveInputRef}
            id="restore-archive-input"
            type="file"
            accept=".zip,application/zip"
            className={styles.fileInput}
            onChange={(e) => handleArchiveSelect(e.target.files)}
            disabled={importing}
            aria-label="Archive ZIP de sauvegarde Stério"
          />
          <div className={styles.actions}>
            <Button
              variant="secondary"
              disabled={importing}
              onClick={() => archiveInputRef.current?.click()}
            >
              Choisir une archive
            </Button>
          </div>
          <p className={styles.selectedFileName}>
            {archiveFile
              ? archiveFile.name
              : 'Aucune archive sélectionnée'}
          </p>
          {importError ? (
            <p className={styles.error} role="alert">
              {importError}
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button
              onClick={handleOpenRestoreConfirm}
              disabled={!archiveFile || importing || restoreReloadInSec !== null}
            >
              Restaurer la sauvegarde
            </Button>
          </div>
        </div>
      </Card>

      <Card title="Export de l’historique">
        <div className={styles.exportBlock}>
          <p className={styles.hint}>
            Exportez vos cycles en PDF, avec les pièces jointes et un fichier
            récapitulatif, pour les conserver hors de Stério ou les transmettre.
            La préparation peut prendre quelques minutes si vous avez beaucoup
            d’historique.
          </p>
          {historyExportError ? (
            <p className={styles.error} role="alert">
              {historyExportError}
            </p>
          ) : null}
          {historyExportSuccess ? (
            <p className={styles.success} role="status">
              {historyExportSuccess}
            </p>
          ) : null}
          <div className={styles.actions}>
            <Button
              onClick={() => void handleHistoryExport()}
              disabled={historyExporting}
            >
              {historyExporting
                ? 'Génération en cours…'
                : 'Enregistrer l’historique'}
            </Button>
          </div>
        </div>
      </Card>

      {confirmRestore && archiveFile ? (
        <Modal
          title="Restaurer cette sauvegarde ?"
          onClose={() => !importing && setConfirmRestore(false)}
          footer={
            <>
              <Button
                variant="secondary"
                disabled={importing}
                onClick={() => setConfirmRestore(false)}
              >
                Annuler
              </Button>
              <Button
                disabled={importing}
                onClick={() => void handleConfirmRestore()}
              >
                {importing ? 'Restauration…' : 'Restaurer définitivement'}
              </Button>
            </>
          }
        >
          <p className={styles.restoreWarning}>
            L’historique actuel et toutes les pièces jointes seront
            définitivement remplacés par le contenu de l’archive. Cette action
            est irréversible.
          </p>
        </Modal>
      ) : null}

      {/* Génération archive documentaire : non fermable pendant le run. */}
      {historyExportOpen ? (
        <Modal
          title="Export de l’historique"
          onClose={() => {
            // Fermeture bloquée pendant la génération (évite d’abandonner la jauge).
          }}
        >
          <div className={styles.progressBlock}>
            <p className={styles.hint}>
              Génération de l’archive en cours. Cela peut prendre plusieurs
              minutes si vous avez beaucoup de cycles — ne fermez pas cette
              page.
            </p>
            <div
              className={styles.progressTrack}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                historyExportStatus
                  ? historyExportProgressPercent(historyExportStatus)
                  : 0
              }
              aria-label="Progression de l’export de l’historique"
            >
              <div
                className={styles.progressFill}
                style={{
                  width: `${
                    historyExportStatus
                      ? historyExportProgressPercent(historyExportStatus)
                      : 0
                  }%`,
                }}
              />
            </div>
            <p className={styles.progressMeta} aria-live="polite">
              {historyExportStatus
                ? `${historyExportPhaseLabel(historyExportStatus.phase)}${
                    historyExportStatus.total > 0 &&
                    (historyExportStatus.phase === 'reports' ||
                      historyExportStatus.phase === 'attachments')
                      ? ` ${historyExportStatus.current} / ${historyExportStatus.total}`
                      : ''
                  }`
                : 'Démarrage…'}
            </p>
          </div>
        </Modal>
      ) : null}

      {/* Succès : popup centrée lisible ; fermée automatiquement au reload. */}
      {importSuccess && restoreReloadInSec !== null ? (
        <Modal
          title="Restauration réussie"
          onClose={() => {
            // Rechargement imminent : pas de fermeture manuelle (évite de
            // perdre le feedback pendant le compte à rebours).
          }}
        >
          <p className={styles.success} role="status">
            {importSuccess}
          </p>
          <p className={styles.hint}>
            Rechargement automatique dans {restoreReloadInSec}&nbsp;s…
          </p>
        </Modal>
      ) : null}

      <AboutSection />
    </section>
  );
}
