/**
 * Fiche cycle complète — détail, pièces jointes, PDF, export CSV, édition et
 * suppression (M5 + évolution CSV).
 *
 * Remplace la fiche minimale M3 : checklist, identifiants, dépôt de photos,
 * avertissement explicite si la charge change (étiquettes invalidées, PRD §7.6).
 * L’export CSV (1 ligne = 1 exemplaire) sert l’import dans un logiciel tiers
 * de génération d’étiquettes.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  applyDeviceOrder,
  chargeSignature,
  CONFORMITY_CHECKLIST_POINTS,
  MAX_CYCLE_ITEM_LINES,
  MAX_CYCLE_ITEM_QUANTITY,
  MAX_CYCLE_TOTAL_DEVICES,
  type Attachment,
  type Cycle,
  type CycleStatus,
  type Device,
  type Operator,
  type Sterilizer,
  type UpdateCycleInput,
} from '@sterio/shared';

import {
  attachmentFileUrl,
  deleteAttachment,
  deleteCycle,
  downloadAttachment,
  downloadCycleLabelsPdf,
  downloadCycleReportPdf,
  downloadCycleCsv,
  fetchAttachments,
  fetchCycle,
  renameAttachment,
  updateCycle,
  uploadAttachments,
} from '../../api/cycles';
import { openForPrint } from '../../api/print';
import { fetchActiveDevices, fetchDevices } from '../../api/devices';
import { fetchOperators } from '../../api/operators';
import { fetchSterilizers } from '../../api/sterilizers';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { useUiPreferences } from '../../hooks/useUiPreferences';
import { cycleStatusLabel, displayCategory, formatDateFr } from '../../utils/display';
import styles from './CycleDetailPage.module.css';

/** État de navigation optionnel après validation de l’assistant. */
interface CycleDetailLocationState {
  labelsPrintWarning?: string;
}

/** Texte d’erreur affichable, ou le repli français s’il manque. */
function failureMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim() !== '') {
    return err.message;
  }
  return fallback;
}

/** Classe CSS du badge de statut. */
function statusClass(status: CycleStatus): string {
  switch (status) {
    case 'conforme':
      return styles.statusConforme;
    case 'non_conforme':
      return styles.statusNonConforme;
    case 'test':
      return styles.statusTest;
  }
}

/** Formate une taille de fichier pour l’affichage. */
function formatBytes(size: number): string {
  if (size < 1024) return `${size} o`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} Ko`;
  return `${(size / (1024 * 1024)).toFixed(1)} Mo`;
}

/**
 * Sépare stem / extension pour l’édition du nom (extension figée).
 * Même logique que le serveur (`path.extname`) : dernier suffixe après le point.
 */
function splitAttachmentFilename(filename: string): {
  stem: string;
  extension: string;
} {
  const base = filename.trim().split(/[/\\]/).pop() || 'fichier';
  const lastDot = base.lastIndexOf('.');
  if (lastDot <= 0) {
    return { stem: base, extension: '' };
  }
  return {
    stem: base.slice(0, lastDot),
    extension: base.slice(lastDot),
  };
}

interface EditFormState {
  cycleDate: string;
  cycleNumber: string;
  sterilizerId: string;
  operatorId: string;
  mode: 'normal' | 'test';
  checklistValidated: boolean;
  nonconformityReason: string;
  quantities: Record<number, number>;
}

/**
 * Affiche la fiche complète d’un cycle : infos, charge, PJ, PDF, édition, suppression.
 */
export function CycleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { preferences } = useUiPreferences();

  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [labelsPrintWarning, setLabelsPrintWarning] = useState<string | null>(
    null,
  );
  const [pendingDocument, setPendingDocument] = useState<
    'labels' | 'report-print' | 'report-save' | 'csv' | null
  >(null);
  const [savingAttachmentId, setSavingAttachmentId] = useState<number | null>(
    null,
  );
  const [attachError, setAttachError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<Attachment | null>(null);
  const [deleteAttachId, setDeleteAttachId] = useState<number | null>(null);
  const [renameTarget, setRenameTarget] = useState<Attachment | null>(null);
  const [renameStem, setRenameStem] = useState('');
  const [renameExtension, setRenameExtension] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [confirmDeleteCycle, setConfirmDeleteCycle] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditFormState | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmChargeChange, setConfirmChargeChange] = useState(false);
  const [sterilizers, setSterilizers] = useState<Sterilizer[]>([]);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [deviceSearch, setDeviceSearch] = useState('');

  const cycleId = Number(id);

  const loadAll = useCallback(async (targetId: number) => {
    setLoading(true);
    setError(null);
    try {
      const [cycleData, atts] = await Promise.all([
        fetchCycle(targetId),
        fetchAttachments(targetId),
      ]);
      setCycle(cycleData);
      setAttachments(atts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cycle introuvable.');
      setCycle(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!Number.isInteger(cycleId) || cycleId <= 0) {
      setError('Identifiant de cycle invalide.');
      setLoading(false);
      return;
    }
    void loadAll(cycleId);
  }, [cycleId, loadAll]);

  // Affiche l’avertissement si l’ouverture automatique des étiquettes a échoué.
  useEffect(() => {
    const state = location.state as CycleDetailLocationState | null;
    if (state?.labelsPrintWarning) {
      setLabelsPrintWarning(state.labelsPrintWarning);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.pathname, location.state, navigate]);

  // Scroll vers la section pièces jointes si ancre #attachments.
  useEffect(() => {
    if (location.hash === '#attachments' && !loading) {
      document.getElementById('attachments')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [location.hash, loading, attachments.length]);

  /**
   * Ouvre les étiquettes dans le lecteur.
   * Sans pont, retombe sur l’enregistrement du PDF.
   */
  const handlePrintLabels = async () => {
    if (!cycle) return;
    setPdfError(null);
    setPendingDocument('labels');
    let recording = false;
    try {
      const outcome = await openForPrint('labels', cycle.id);
      if (outcome === 'save') {
        recording = true;
        await downloadCycleLabelsPdf(cycle.id, cycle.cycleNumber);
      }
    } catch (err) {
      setPdfError(
        failureMessage(
          err,
          recording ? 'Enregistrement impossible.' : 'Impression impossible.',
        ),
      );
    } finally {
      setPendingDocument(null);
    }
  };

  /**
   * Ouvre le rapport dans le lecteur.
   * Sans pont, retombe sur l’enregistrement du PDF.
   */
  const handlePrintReport = async () => {
    if (!cycle) return;
    setPdfError(null);
    setPendingDocument('report-print');
    let recording = false;
    try {
      const outcome = await openForPrint('report', cycle.id);
      if (outcome === 'save') {
        recording = true;
        await downloadCycleReportPdf(cycle.id, cycle.cycleNumber);
      }
    } catch (err) {
      setPdfError(
        failureMessage(
          err,
          recording ? 'Enregistrement impossible.' : 'Impression impossible.',
        ),
      );
    } finally {
      setPendingDocument(null);
    }
  };

  /** Boîte « Enregistrer sous » du rapport, sans ouvrir le fichier ensuite. */
  const handleSaveReport = async () => {
    if (!cycle) return;
    setPdfError(null);
    setPendingDocument('report-save');
    try {
      await downloadCycleReportPdf(cycle.id, cycle.cycleNumber);
    } catch (err) {
      setPdfError(failureMessage(err, 'Enregistrement impossible.'));
    } finally {
      setPendingDocument(null);
    }
  };

  /** Export CSV pour import dans un logiciel tiers d’étiquettes. */
  const handleDownloadCsv = async () => {
    if (!cycle) return;
    setCsvError(null);
    setPendingDocument('csv');
    try {
      await downloadCycleCsv(cycle.id, cycle.cycleNumber, cycle.cycleDate);
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Export CSV impossible.');
    } finally {
      setPendingDocument(null);
    }
  };

  /** Enregistre une pièce jointe, sans l’ouvrir ensuite. */
  const handleSaveAttachment = async (attachmentId: number, filename: string) => {
    setAttachError(null);
    setSavingAttachmentId(attachmentId);
    try {
      await downloadAttachment(attachmentId, filename);
    } catch (err) {
      setAttachError(failureMessage(err, 'Enregistrement impossible.'));
    } finally {
      setSavingAttachmentId(null);
    }
  };

  const handleUpload = async (fileList: FileList | null) => {
    if (!cycle || !fileList || fileList.length === 0) return;
    setAttachError(null);
    setUploading(true);
    try {
      await uploadAttachments(cycle.id, fileList);
      const atts = await fetchAttachments(cycle.id);
      setAttachments(atts);
    } catch (err) {
      setAttachError(
        err instanceof Error ? err.message : 'Dépôt de fichier impossible.',
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleConfirmDeleteAttachment = async () => {
    if (deleteAttachId == null) return;
    setAttachError(null);
    try {
      await deleteAttachment(deleteAttachId);
      setAttachments((prev) => prev.filter((a) => a.id !== deleteAttachId));
      if (preview?.id === deleteAttachId) {
        setPreview(null);
      }
    } catch (err) {
      setAttachError(
        err instanceof Error ? err.message : 'Suppression impossible.',
      );
    } finally {
      setDeleteAttachId(null);
    }
  };

  /** Ouvre la modale de renommage avec le stem actuel prérempli. */
  const openRenameModal = (att: Attachment) => {
    const { stem, extension } = splitAttachmentFilename(att.originalFilename);
    setRenameTarget(att);
    setRenameStem(stem);
    setRenameExtension(extension);
    setRenameError(null);
  };

  /** Ferme la modale de renommage (ignoré pendant l’enregistrement). */
  const closeRenameModal = () => {
    if (renaming) return;
    setRenameTarget(null);
    setRenameStem('');
    setRenameExtension('');
    setRenameError(null);
  };

  /**
   * Confirme le renommage : stem éditable, extension figée côté serveur.
   * Homonymes refusés (message d’erreur API en français).
   */
  const handleConfirmRenameAttachment = async () => {
    if (!renameTarget) return;
    const stem = renameStem.trim();
    if (!stem) {
      setRenameError('Le nom de fichier ne peut pas être vide.');
      return;
    }
    setRenaming(true);
    setRenameError(null);
    setAttachError(null);
    try {
      const updated = await renameAttachment(renameTarget.id, stem);
      setAttachments((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a)),
      );
      if (preview?.id === updated.id) {
        setPreview(updated);
      }
      setRenameTarget(null);
      setRenameStem('');
      setRenameExtension('');
    } catch (err) {
      setRenameError(
        err instanceof Error ? err.message : 'Renommage impossible.',
      );
    } finally {
      setRenaming(false);
    }
  };

  const handleDeleteCycle = async () => {
    if (!cycle) return;
    setDeleting(true);
    try {
      await deleteCycle(cycle.id);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
      setConfirmDeleteCycle(false);
    } finally {
      setDeleting(false);
    }
  };

  const openEditModal = async () => {
    if (!cycle) return;
    setEditError(null);
    setConfirmChargeChange(false);
    setDeviceSearch('');
    try {
      const [sters, ops, activeDevs, allDevs] = await Promise.all([
        fetchSterilizers(),
        fetchOperators(),
        fetchActiveDevices(),
        fetchDevices(),
      ]);
      setSterilizers(sters);
      setOperators(ops);
      // Inclut les dispositifs actifs + ceux déjà dans la charge (même archivés).
      const chargeIds = new Set(cycle.items.map((i) => i.deviceId));
      const merged = new Map<number, Device>();
      for (const d of allDevs) {
        if (!d.archived || chargeIds.has(d.id)) {
          merged.set(d.id, d);
        }
      }
      for (const d of activeDevs) {
        merged.set(d.id, d);
      }
      // Même ordre catalogue que Dispositifs / wizard (archivés en fin).
      setDevices(
        applyDeviceOrder([...merged.values()], preferences.deviceOrderIds),
      );

      const quantities: Record<number, number> = {};
      for (const item of cycle.items) {
        quantities[item.deviceId] = item.quantity;
      }

      setEditForm({
        cycleDate: cycle.cycleDate.slice(0, 10),
        cycleNumber: String(cycle.cycleNumber),
        sterilizerId: String(cycle.sterilizerId),
        operatorId: String(cycle.operatorId),
        mode: cycle.status === 'test' ? 'test' : 'normal',
        checklistValidated: cycle.status === 'conforme',
        nonconformityReason: cycle.nonconformityReason ?? '',
        quantities,
      });
      setEditOpen(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossible d’ouvrir l’édition.',
      );
    }
  };

  const buildUpdatePayload = (form: EditFormState): UpdateCycleInput => {
    // Suit l’ordre catalogue affiché (pas Object.entries) pour rester aligné
    // avec Dispositifs / wizard.
    const items =
      form.mode === 'test'
        ? []
        : devices
            .filter((device) => (form.quantities[device.id] ?? 0) > 0)
            .map((device) => ({
              deviceId: device.id,
              quantity: form.quantities[device.id] ?? 0,
            }));

    return {
      cycleDate: form.cycleDate,
      cycleNumber: Number(form.cycleNumber),
      sterilizerId: Number(form.sterilizerId),
      operatorId: Number(form.operatorId),
      checklistValidated: form.mode === 'test' ? false : form.checklistValidated,
      nonconformityReason:
        form.mode !== 'test' && !form.checklistValidated
          ? form.nonconformityReason
          : undefined,
      items,
      mode: form.mode,
    };
  };

  const submitEdit = async (form: EditFormState) => {
    if (!cycle) return;
    setSaving(true);
    setEditError(null);
    try {
      const updated = await updateCycle(cycle.id, buildUpdatePayload(form));
      setCycle(updated);
      setEditOpen(false);
      setConfirmChargeChange(false);
      setEditForm(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Enregistrement impossible.');
      setConfirmChargeChange(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!cycle || !editForm) return;

    if (!editForm.cycleDate || !editForm.cycleNumber) {
      setEditError('Date et numéro de cycle sont requis.');
      return;
    }
    if (editForm.mode !== 'test' && !editForm.checklistValidated) {
      if (!editForm.nonconformityReason.trim()) {
        setEditError('Le motif de non-conformité est requis.');
        return;
      }
    }

    const newItems =
      editForm.mode === 'test'
        ? []
        : Object.entries(editForm.quantities)
            .filter(([, qty]) => qty > 0)
            .map(([deviceId, quantity]) => ({
              deviceId: Number(deviceId),
              quantity,
            }));

    if (editForm.mode !== 'test' && newItems.length === 0) {
      setEditError('La charge doit contenir au moins un dispositif.');
      return;
    }

    const totalQty = newItems.reduce((sum, i) => sum + i.quantity, 0);
    if (newItems.length > MAX_CYCLE_ITEM_LINES) {
      setEditError(
        `La charge ne peut pas contenir plus de ${MAX_CYCLE_ITEM_LINES} types de dispositifs distincts.`,
      );
      return;
    }
    if (totalQty > MAX_CYCLE_TOTAL_DEVICES) {
      setEditError(`Le total de la charge ne peut pas dépasser ${MAX_CYCLE_TOTAL_DEVICES}.`);
      return;
    }

    const originalSig = chargeSignature(
      cycle.items.map((i) => ({ deviceId: i.deviceId, quantity: i.quantity })),
    );
    const newSig = chargeSignature(newItems);
    const chargeChanged = originalSig !== newSig;
    const dateChanged = editForm.cycleDate !== cycle.cycleDate.slice(0, 10);
    const cycleNumberChanged = Number(editForm.cycleNumber) !== cycle.cycleNumber;
    const sterilizerIdChanged =
      Number(editForm.sterilizerId) !== cycle.sterilizerId;
    // Avertissement seulement s’il existe (ou existera) des identifiants d’exemplaires
    // à invalider — pas pour un cycle de test (étiquette textuelle sans ID).
    const hadOrWillHaveInstances =
      editForm.mode !== 'test' &&
      (cycle.items.some((i) => i.instances.length > 0) || newItems.length > 0);
    const invalidatesLabels =
      hadOrWillHaveInstances &&
      (chargeChanged || dateChanged || cycleNumberChanged || sterilizerIdChanged);

    if (invalidatesLabels && !confirmChargeChange) {
      setConfirmChargeChange(true);
      return;
    }

    await submitEdit(editForm);
  };

  const filteredDevices = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    if (!q) return devices;
    return devices.filter(
      (d) =>
        d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q),
    );
  }, [devices, deviceSearch]);

  const editTotal = useMemo(() => {
    if (!editForm) return 0;
    return Object.values(editForm.quantities).reduce((s, q) => s + q, 0);
  }, [editForm]);

  if (loading) {
    return (
      <section className={styles.page}>
        <p className={styles.placeholder}>Chargement du cycle…</p>
      </section>
    );
  }

  if (error || !cycle) {
    return (
      <section className={styles.page}>
        <p className={styles.placeholder}>{error ?? 'Cycle introuvable.'}</p>
        <Link to="/">
          <Button variant="secondary">Retour au tableau de bord</Button>
        </Link>
      </section>
    );
  }

  const totalDevices = cycle.items.reduce((sum, item) => sum + item.quantity, 0);
  /**
   * Étiquettes : multi-pages (conforme) ou page unique (test).
   * Un cycle non conforme ne produit aucune étiquette.
   */
  const canPrintLabels =
    cycle.status === 'conforme' || cycle.status === 'test';
  const labelsButtonLabel =
    cycle.status === 'test' ? 'Imprimer l’étiquette' : 'Imprimer les étiquettes';
  /** Export CSV utile seulement s’il existe au moins un exemplaire étiqueté. */
  const canExportCsv = cycle.items.some((item) => item.instances.length > 0);

  return (
    <section className={styles.page}>
      <PageHeader
        icon={ClipboardList}
        title={`Cycle n° ${cycle.cycleNumber} — ${cycle.sterilizerName}`}
        subtitle={`Enregistré le ${formatDateFr(cycle.cycleDate)}`}
        actions={
          <span className={`${styles.statusBadge} ${statusClass(cycle.status)}`}>
            {cycleStatusLabel(cycle.status)}
          </span>
        }
      />

      <Card title="Informations">
        <div className={styles.metaGrid}>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>Date du cycle</span>
            <span className={styles.metaValue}>{formatDateFr(cycle.cycleDate)}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>Stérilisateur</span>
            <span className={styles.metaValue}>
              {cycle.sterilizerName} ({cycle.sterilizerShortCode})
            </span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>Opérateur</span>
            <span className={styles.metaValue}>{cycle.operatorName}</span>
          </div>
          <div className={styles.metaRow}>
            <span className={styles.metaLabel}>N° de cycle</span>
            <span className={styles.metaValue}>{cycle.cycleNumber}</span>
          </div>
        </div>

        {cycle.nonconformityReason ? (
          <div className={styles.reason}>
            <strong>Motif de non-conformité :</strong> {cycle.nonconformityReason}
          </div>
        ) : null}
      </Card>

      <Card title="Documents">
        {labelsPrintWarning ? (
          <p className={styles.pdfWarning} role="alert">
            {labelsPrintWarning}
          </p>
        ) : null}
        <div className={styles.pdfActions}>
          {canPrintLabels ? (
            <Button
              onClick={() => void handlePrintLabels()}
              disabled={pendingDocument !== null}
            >
              {pendingDocument === 'labels' ? 'Préparation…' : labelsButtonLabel}
            </Button>
          ) : (
            <p className={styles.pdfHint}>
              Les étiquettes ne sont pas disponibles pour un cycle non conforme.
            </p>
          )}
          <Button
            variant="secondary"
            onClick={() => void handlePrintReport()}
            disabled={pendingDocument !== null}
          >
            {pendingDocument === 'report-print' ? 'Préparation…' : 'Imprimer le rapport'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleSaveReport()}
            disabled={pendingDocument !== null}
          >
            {pendingDocument === 'report-save' ? 'Préparation…' : 'Enregistrer le rapport'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleDownloadCsv()}
            disabled={!canExportCsv || pendingDocument !== null}
          >
            {pendingDocument === 'csv' ? 'Export…' : 'Exporter CSV'}
          </Button>
        </div>
        {!canExportCsv ? (
          <p className={styles.csvHint}>
            L’export CSV est disponible une fois le cycle conforme et les
            étiquettes générées.
          </p>
        ) : null}
        {pdfError ? <p className={styles.pdfError}>{pdfError}</p> : null}
        {csvError ? <p className={styles.pdfError}>{csvError}</p> : null}
      </Card>

      <Card title="Pièces jointes">
        <div id="attachments" className={styles.attachSection}>
          <p className={styles.attachHint}>
            Déposez les photos de tests (JPG, PNG) ou documents PDF (max. 20 Mo
            par fichier).
          </p>
          <div className={styles.attachActions}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
              multiple
              className={styles.fileInput}
              onChange={(e) => void handleUpload(e.target.files)}
              disabled={uploading}
            />
            <Button
              variant="secondary"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? 'Dépôt en cours…' : 'Déposer des fichiers'}
            </Button>
          </div>
          {attachError ? <p className={styles.pdfError}>{attachError}</p> : null}

          {cycle.status === 'test' && attachments.length === 0 ? (
            <div className={styles.testPhotoReminder} role="status">
              <strong>Aucune photo de test déposée</strong>
              <p>
                Ce cycle de test n’a pas encore de pièce jointe. Déposez la photo
                du test (Bowie-Dick / Hélix) avec le bouton ci-dessus.
              </p>
              <Button
                variant="secondary"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                Déposer la photo du test
              </Button>
            </div>
          ) : null}

          {attachments.length === 0 && cycle.status !== 'test' ? (
            <p className={styles.placeholder}>Aucune pièce jointe pour ce cycle.</p>
          ) : attachments.length === 0 ? null : (
            <ul className={styles.attachList}>
              {attachments.map((att) => (
                <li key={att.id} className={styles.attachItem}>
                  <div className={styles.attachMeta}>
                    <strong>{att.originalFilename}</strong>
                    <span>
                      {att.mimeType} — {formatBytes(att.sizeBytes)}
                    </span>
                  </div>
                  <div className={styles.attachItemActions}>
                    <Button
                      variant="ghost"
                      onClick={() => setPreview(att)}
                    >
                      Aperçu
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={savingAttachmentId === att.id}
                      onClick={() =>
                        void handleSaveAttachment(att.id, att.originalFilename)
                      }
                    >
                      {savingAttachmentId === att.id ? 'Préparation…' : 'Enregistrer'}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => openRenameModal(att)}
                    >
                      Renommer
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => setDeleteAttachId(att.id)}
                    >
                      Supprimer
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {cycle.items.length > 0 ? (
        <Card title={`Charge (${totalDevices} dispositif${totalDevices !== 1 ? 's' : ''})`}>
          <div className={styles.chargeTableWrap}>
            <table className={styles.chargeTable}>
              <thead>
                <tr>
                  <th>Dispositif</th>
                  <th>Catégorie</th>
                  <th>Qté</th>
                  <th>DLU</th>
                  {cycle.status === 'conforme' ? <th>Identifiants</th> : null}
                </tr>
              </thead>
              <tbody>
                {cycle.items.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Dispositif">{item.deviceNameFrozen}</td>
                    <td data-label="Catégorie">
                      {displayCategory(item.deviceCategoryFrozen)}
                    </td>
                    <td data-label="Qté">{item.quantity}</td>
                    <td data-label="DLU">{formatDateFr(item.dluDateFrozen)}</td>
                    {cycle.status === 'conforme' ? (
                      <td className={styles.instancesCell} data-label="Identifiants">
                        {item.instances.length > 0 ? (
                          <ul className={styles.instancesList}>
                            {item.instances.map((inst) => (
                              <li key={inst.id}>{inst.uniqueId}</li>
                            ))}
                          </ul>
                        ) : (
                          '—'
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card title="Charge">
          <p className={styles.placeholder}>
            Aucun dispositif (cycle de test).
          </p>
        </Card>
      )}

      {cycle.status !== 'test' ? (
        <Card title="Check-list de conformité">
          <ul className={styles.checklist}>
            {CONFORMITY_CHECKLIST_POINTS.map((point) => (
              <li key={point} className={styles.checklistItem}>
                <span
                  className={
                    cycle.checklistValidated
                      ? styles.checkOk
                      : styles.checkKo
                  }
                  aria-hidden
                >
                  {cycle.checklistValidated ? '✓' : '✗'}
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <p className={styles.checklistSummary}>
            {cycle.checklistValidated
              ? 'Check-list validée — cycle conforme.'
              : 'Check-list non validée — cycle non conforme.'}
          </p>
        </Card>
      ) : null}

      <div className={styles.actions}>
        <Button onClick={() => void openEditModal()}>
          Modifier
        </Button>
        <Button
          variant="secondary"
          onClick={() => setConfirmDeleteCycle(true)}
        >
          Supprimer
        </Button>
        <Link to="/etiquettes">
          <Button variant="secondary">Nouveau cycle</Button>
        </Link>
      </div>

      {/* Aperçu pièce jointe */}
      {preview ? (
        <Modal
          title={preview.originalFilename}
          onClose={() => setPreview(null)}
          footer={
            <Button variant="secondary" onClick={() => setPreview(null)}>
              Fermer
            </Button>
          }
        >
          {preview.mimeType.startsWith('image/') ? (
            <img
              className={styles.previewImage}
              src={attachmentFileUrl(preview.id)}
              alt={preview.originalFilename}
            />
          ) : (
            <iframe
              className={styles.previewFrame}
              title={preview.originalFilename}
              src={attachmentFileUrl(preview.id)}
            />
          )}
        </Modal>
      ) : null}

      {/* Confirmation suppression PJ */}
      {deleteAttachId != null ? (
        <Modal
          title="Supprimer la pièce jointe ?"
          onClose={() => setDeleteAttachId(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDeleteAttachId(null)}>
                Annuler
              </Button>
              <Button onClick={() => void handleConfirmDeleteAttachment()}>
                Supprimer
              </Button>
            </>
          }
        >
          <p>
            Cette action est définitive. Le fichier sera retiré du cycle et du
            stockage local.
          </p>
        </Modal>
      ) : null}

      {/* Renommage PJ — stem éditable, extension figée */}
      {renameTarget ? (
        <Modal
          title="Renommer la pièce jointe"
          onClose={closeRenameModal}
          footer={
            <>
              <Button
                variant="secondary"
                disabled={renaming}
                onClick={closeRenameModal}
              >
                Annuler
              </Button>
              <Button
                disabled={renaming || !renameStem.trim()}
                onClick={() => void handleConfirmRenameAttachment()}
              >
                {renaming ? 'Enregistrement…' : 'Confirmer'}
              </Button>
            </>
          }
        >
          <p className={styles.renameHint}>
            Seul le nom est modifiable. L’extension{' '}
            <strong>{renameExtension || '(aucune)'}</strong> reste figée. Deux
            pièces jointes du même cycle ne peuvent pas partager le même nom.
          </p>
          <div className={styles.renameRow}>
            <div className={styles.renameInput}>
              <Input
                label="Nouveau nom"
                name="attachment-stem"
                value={renameStem}
                onChange={(e) => setRenameStem(e.target.value)}
                disabled={renaming}
                autoComplete="off"
                {...(renameExtension
                  ? { 'aria-describedby': 'attachment-extension-hint' }
                  : {})}
              />
            </div>
            {renameExtension ? (
              <span
                id="attachment-extension-hint"
                className={styles.renameExtension}
                aria-label={`Extension figée ${renameExtension}`}
              >
                {renameExtension}
              </span>
            ) : null}
          </div>
          {renameError ? <p className={styles.pdfError}>{renameError}</p> : null}
        </Modal>
      ) : null}

      {/* Confirmation suppression cycle */}
      {confirmDeleteCycle ? (
        <Modal
          title="Supprimer ce cycle ?"
          onClose={() => !deleting && setConfirmDeleteCycle(false)}
          footer={
            <>
              <Button
                variant="secondary"
                disabled={deleting}
                onClick={() => setConfirmDeleteCycle(false)}
              >
                Annuler
              </Button>
              <Button disabled={deleting} onClick={() => void handleDeleteCycle()}>
                {deleting ? 'Suppression…' : 'Supprimer définitivement'}
              </Button>
            </>
          }
        >
          <p>
            Le cycle n° {cycle.cycleNumber}, ses exemplaires et toutes ses pièces
            jointes seront définitivement supprimés. Cette action est
            irréversible.
          </p>
        </Modal>
      ) : null}

      {/* Édition */}
      {editOpen && editForm ? (
        <Modal
          title={`Modifier le cycle n° ${cycle.cycleNumber}`}
          onClose={() => {
            if (!saving) {
              setEditOpen(false);
              setConfirmChargeChange(false);
            }
          }}
          footer={
            <>
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => {
                  setEditOpen(false);
                  setConfirmChargeChange(false);
                }}
              >
                Annuler
              </Button>
              <Button disabled={saving} onClick={() => void handleSaveEdit()}>
                {saving
                  ? 'Enregistrement…'
                  : confirmChargeChange
                    ? 'Confirmer malgré l’avertissement'
                    : 'Enregistrer'}
              </Button>
            </>
          }
        >
          {confirmChargeChange ? (
            <div className={styles.chargeWarning} role="alert">
              <strong>Attention — recalcul des identifiants</strong>
              <p>
                La charge, la date, le n° de cycle ou le stérilisateur ont changé :
                les identifiants uniques vont être recalculés. Les étiquettes déjà
                imprimées pour ce cycle ne seront plus valables.
              </p>
            </div>
          ) : null}

          {editError ? <p className={styles.pdfError}>{editError}</p> : null}

          <div className={styles.editGrid}>
            <Input
              label="Date du cycle"
              type="date"
              value={editForm.cycleDate}
              onChange={(e) =>
                setEditForm((f) => (f ? { ...f, cycleDate: e.target.value } : f))
              }
            />
            <Input
              label="N° de cycle"
              type="number"
              min={1}
              value={editForm.cycleNumber}
              onChange={(e) =>
                setEditForm((f) => (f ? { ...f, cycleNumber: e.target.value } : f))
              }
            />
            <label className={styles.selectField}>
              <span className={styles.selectLabel}>Stérilisateur</span>
              <select
                className={styles.select}
                value={editForm.sterilizerId}
                onChange={(e) =>
                  setEditForm((f) =>
                    f ? { ...f, sterilizerId: e.target.value } : f,
                  )
                }
              >
                {sterilizers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.archived ? ' (archivé)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.selectField}>
              <span className={styles.selectLabel}>Opérateur</span>
              <select
                className={styles.select}
                value={editForm.operatorId}
                onChange={(e) =>
                  setEditForm((f) =>
                    f ? { ...f, operatorId: e.target.value } : f,
                  )
                }
              >
                {operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.archived ? ' (archivé)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset className={styles.fieldset}>
            <legend>Type de cycle</legend>
            <label className={styles.radioLabel}>
              <input
                type="radio"
                name="edit-mode"
                checked={editForm.mode === 'normal'}
                onChange={() =>
                  setEditForm((f) => (f ? { ...f, mode: 'normal' } : f))
                }
              />
              Cycle normal
            </label>
            <label className={styles.radioLabel}>
              <input
                type="radio"
                name="edit-mode"
                checked={editForm.mode === 'test'}
                onChange={() =>
                  setEditForm((f) =>
                    f
                      ? {
                          ...f,
                          mode: 'test',
                          checklistValidated: false,
                          quantities: {},
                        }
                      : f,
                  )
                }
              />
              Cycle de test
            </label>
          </fieldset>

          {editForm.mode !== 'test' ? (
            <>
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={editForm.checklistValidated}
                  onChange={(e) =>
                    setEditForm((f) =>
                      f
                        ? { ...f, checklistValidated: e.target.checked }
                        : f,
                    )
                  }
                />
                Checklist de conformité validée
              </label>
              {!editForm.checklistValidated ? (
                <Input
                  label="Motif de non-conformité"
                  value={editForm.nonconformityReason}
                  onChange={(e) =>
                    setEditForm((f) =>
                      f ? { ...f, nonconformityReason: e.target.value } : f,
                    )
                  }
                />
              ) : null}

              <div className={styles.chargeEdit}>
                <p className={styles.chargeEditTitle}>
                  Charge — total : {editTotal} dispositif
                  {editTotal !== 1 ? 's' : ''}
                </p>
                <Input
                  label="Rechercher un dispositif"
                  type="search"
                  value={deviceSearch}
                  onChange={(e) => setDeviceSearch(e.target.value)}
                />
                <ul className={styles.deviceEditList}>
                  {filteredDevices.map((device) => {
                    const qty = editForm.quantities[device.id] ?? 0;
                    return (
                      <li key={device.id} className={styles.deviceEditRow}>
                        <span>
                          {device.name}
                          {device.category.trim() ? (
                            <small> — {displayCategory(device.category)}</small>
                          ) : null}
                          {device.archived ? (
                            <small> (archivé)</small>
                          ) : null}
                        </span>
                        <div className={styles.qtyControls}>
                          <Button
                            variant="ghost"
                            aria-label={`Diminuer ${device.name}`}
                            disabled={qty <= 0}
                            onClick={() =>
                              setEditForm((f) => {
                                if (!f) return f;
                                const next = Math.max(0, (f.quantities[device.id] ?? 0) - 1);
                                return {
                                  ...f,
                                  quantities: { ...f.quantities, [device.id]: next },
                                };
                              })
                            }
                          >
                            −
                          </Button>
                          <span className={styles.qtyValue}>{qty}</span>
                          <Button
                            variant="ghost"
                            aria-label={`Augmenter ${device.name}`}
                            disabled={
                              qty >= MAX_CYCLE_ITEM_QUANTITY ||
                              editTotal >= MAX_CYCLE_TOTAL_DEVICES
                            }
                            onClick={() =>
                              setEditForm((f) => {
                                if (!f) return f;
                                const next = Math.min(
                                  MAX_CYCLE_ITEM_QUANTITY,
                                  (f.quantities[device.id] ?? 0) + 1,
                                );
                                return {
                                  ...f,
                                  quantities: { ...f.quantities, [device.id]: next },
                                };
                              })
                            }
                          >
                            +
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          ) : null}
        </Modal>
      ) : null}
    </section>
  );
}
