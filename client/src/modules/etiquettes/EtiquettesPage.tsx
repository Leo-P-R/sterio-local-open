/**
 * Page Étiquettes — assistant d’enregistrement d’un cycle en 3 étapes.
 *
 * Parcours normal : /etiquettes
 * Cycle de test (sans étape 2) : /etiquettes/test
 *
 * Pré-remplit opérateur / stérilisateur depuis les préférences UI persistées
 * (mémoires distinctes normal vs test) ; enregistre dès la sélection en étape 1.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { FlaskConical, Tags } from 'lucide-react';
import type { Device, Operator, Sterilizer, UpdateUiPreferencesInput } from '@sterio/shared';
import {
  applyDeviceOrder,
  MAX_CYCLE_ITEM_LINES,
  MAX_CYCLE_ITEM_QUANTITY,
  MAX_CYCLE_TOTAL_DEVICES,
  todayIsoDateLocal,
} from '@sterio/shared';

import { createCycle, downloadCycleLabelsPdf, uploadAttachments } from '../../api/cycles';
import { openForPrint } from '../../api/print';
import { fetchActiveDevices } from '../../api/devices';
import { fetchActiveOperators } from '../../api/operators';
import { fetchActiveSterilizers } from '../../api/sterilizers';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { PageHeader } from '../../components/PageHeader';
import { useIsNarrowViewport } from '../../hooks/useIsNarrowViewport';
import { useUiPreferences } from '../../hooks/useUiPreferences';
import pageStyles from '../page.module.css';
import styles from './EtiquettesPage.module.css';
import { CycleWizardStep1, type Step1Data } from './CycleWizardStep1';
import { CycleWizardStep2 } from './CycleWizardStep2';
import { CycleWizardStep3 } from './CycleWizardStep3';

const INITIAL_STEP1: Step1Data = {
  cycleDate: todayIsoDateLocal(),
  operatorId: '',
  sterilizerId: '',
  cycleNumber: '',
};

export function EtiquettesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const isTestMode = location.pathname.endsWith('/test');
  /** Écran étroit : pas d’ouverture automatique des étiquettes. */
  const isNarrowViewport = useIsNarrowViewport();
  const { preferences, loading: prefsLoading, patchPreferences } =
    useUiPreferences();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [step1, setStep1] = useState<Step1Data>(INITIAL_STEP1);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [checklistValidated, setChecklistValidated] = useState(false);
  const [nonconformityReason, setNonconformityReason] = useState('');
  /** Photos sélectionnées dans le parcours cycle de test (dépôt optionnel, PRD §7.5). */
  const [testPhotos, setTestPhotos] = useState<File[]>([]);

  const [operators, setOperators] = useState<Operator[]>([]);
  const [sterilizers, setSterilizers] = useState<Sterilizer[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  /**
   * Évite de réappliquer le pré-remplissage après une saisie utilisateur,
   * tout en le réappliquant quand on bascule normal ↔ test.
   */
  const prefillDoneForMode = useRef<'normal' | 'test' | null>(null);

  /** Charge les listes de référence (actifs uniquement). */
  const loadReferenceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [ops, sters, devs] = await Promise.all([
        fetchActiveOperators(),
        fetchActiveSterilizers(),
        fetchActiveDevices(),
      ]);
      setOperators(ops);
      setSterilizers(sters);
      setDevices(devs);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Erreur de chargement.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  /**
   * Dispositifs ordonnés selon la préférence catalogue (wizard étape 2 / 3
   * et charge soumise au serveur dans le même ordre).
   */
  const orderedDevices = useMemo(
    () => applyDeviceOrder(devices, preferences.deviceOrderIds),
    [devices, preferences.deviceOrderIds],
  );

  /**
   * Pré-remplit opérateur / stérilisateur depuis la mémoire du mode courant,
   * uniquement si l’entité est encore dans la liste active (sinon ignore).
   */
  useEffect(() => {
    if (loading || prefsLoading || loadError) {
      return;
    }
    const mode = isTestMode ? 'test' : 'normal';
    if (prefillDoneForMode.current === mode) {
      return;
    }
    prefillDoneForMode.current = mode;

    const rememberedOperatorId = isTestMode
      ? preferences.lastTestOperatorId
      : preferences.lastNormalOperatorId;
    const rememberedSterilizerId = isTestMode
      ? preferences.lastTestSterilizerId
      : preferences.lastNormalSterilizerId;

    const operatorId =
      rememberedOperatorId != null &&
      operators.some((o) => o.id === rememberedOperatorId)
        ? rememberedOperatorId
        : ('' as const);
    const sterilizer =
      rememberedSterilizerId != null
        ? sterilizers.find((s) => s.id === rememberedSterilizerId)
        : undefined;

    setStep1((prev) => ({
      ...prev,
      operatorId,
      sterilizerId: sterilizer ? sterilizer.id : '',
      cycleNumber: sterilizer ? sterilizer.currentCycleNumber + 1 : '',
    }));
  }, [
    loading,
    prefsLoading,
    loadError,
    isTestMode,
    operators,
    sterilizers,
    preferences.lastNormalOperatorId,
    preferences.lastNormalSterilizerId,
    preferences.lastTestOperatorId,
    preferences.lastTestSterilizerId,
  ]);

  /**
   * Met à jour le formulaire étape 1 et persiste opérateur / stérilisateur
   * dès la sélection (mémoire distincte selon le mode).
   */
  const handleStep1Change = useCallback(
    (patch: Partial<Step1Data>) => {
      setStep1((prev) => {
        const next = { ...prev, ...patch };
        if (patch.sterilizerId !== undefined && patch.sterilizerId !== '') {
          const sterilizer = sterilizers.find((s) => s.id === patch.sterilizerId);
          if (sterilizer) {
            next.cycleNumber = sterilizer.currentCycleNumber + 1;
          }
        }
        return next;
      });

      // Persistance immédiate des sélections (ou null si désélection).
      const prefsPatch: UpdateUiPreferencesInput = {};
      if (patch.operatorId !== undefined) {
        const value = patch.operatorId === '' ? null : patch.operatorId;
        if (isTestMode) {
          prefsPatch.lastTestOperatorId = value;
        } else {
          prefsPatch.lastNormalOperatorId = value;
        }
      }
      if (patch.sterilizerId !== undefined) {
        const value = patch.sterilizerId === '' ? null : patch.sterilizerId;
        if (isTestMode) {
          prefsPatch.lastTestSterilizerId = value;
        } else {
          prefsPatch.lastNormalSterilizerId = value;
        }
      }
      if (Object.keys(prefsPatch).length > 0) {
        patchPreferences(prefsPatch);
      }
    },
    [sterilizers, isTestMode, patchPreferences],
  );

  const selectedOperator = useMemo(
    () => operators.find((o) => o.id === step1.operatorId),
    [operators, step1.operatorId],
  );

  const selectedSterilizer = useMemo(
    () => sterilizers.find((s) => s.id === step1.sterilizerId),
    [sterilizers, step1.sterilizerId],
  );

  const handleQuantityChange = useCallback((deviceId: number, quantity: number) => {
    setQuantities((prev) => {
      const cappedQty = Math.min(Math.max(0, quantity), MAX_CYCLE_ITEM_QUANTITY);
      const next = { ...prev, [deviceId]: cappedQty };

      const activeLines = Object.values(next).filter((q) => q > 0).length;
      if (cappedQty > 0 && activeLines > MAX_CYCLE_ITEM_LINES) {
        return prev;
      }

      const total = Object.values(next).reduce((sum, q) => sum + q, 0);
      if (total > MAX_CYCLE_TOTAL_DEVICES) {
        return prev;
      }

      return next;
    });
  }, []);

  const goToStep2Or3 = () => {
    if (isTestMode) {
      setStep(3);
    } else {
      setStep(2);
    }
  };

  const handleSubmit = async () => {
    if (
      step1.operatorId === '' ||
      step1.sterilizerId === '' ||
      step1.cycleNumber === ''
    ) {
      return;
    }

    setSaving(true);
    setSubmitError(null);

    // Suit l’ordre catalogue personnalisé (pas Object.entries) pour aligner
    // les exemplaires / étiquettes sur l’ordre d’affichage du wizard.
    const items = orderedDevices
      .filter((device) => (quantities[device.id] ?? 0) > 0)
      .map((device) => ({
        deviceId: device.id,
        quantity: quantities[device.id] ?? 0,
      }));

    try {
      const cycle = await createCycle({
        cycleDate: step1.cycleDate,
        cycleNumber: step1.cycleNumber,
        sterilizerId: step1.sterilizerId,
        operatorId: step1.operatorId,
        checklistValidated: isTestMode ? false : checklistValidated,
        nonconformityReason:
          !isTestMode && !checklistValidated ? nonconformityReason : undefined,
        items: isTestMode ? [] : items,
        mode: isTestMode ? 'test' : 'normal',
      });

      // Cycle de test : dépôt optionnel de la photo juste après l’enregistrement.
      if (isTestMode && testPhotos.length > 0) {
        try {
          await uploadAttachments(cycle.id, testPhotos);
        } catch (uploadErr) {
          console.error('[sterio] Dépôt photo de test échoué :', uploadErr);
          // L’enregistrement du cycle est déjà OK ; la fiche permettra de redéposer.
        }
      }

      // Cycle conforme, écran assez large : ouverture des étiquettes pour
      // l’impression (PRD §6.5). Un cycle de test ne s’ouvre pas tout seul.
      // Sur un viewport étroit, on redirige seulement : le bouton de la fiche
      // reste disponible.
      let labelsPrintWarning: string | undefined;
      if (cycle.status === 'conforme' && !isNarrowViewport) {
        try {
          const outcome = await openForPrint('labels', cycle.id);
          if (outcome === 'save') {
            await downloadCycleLabelsPdf(cycle.id, cycle.cycleNumber);
          }
        } catch (pdfErr) {
          console.error('[sterio] Impression des étiquettes échouée :', pdfErr);
          labelsPrintWarning =
            'L’impression automatique des étiquettes a échoué. Utilisez le bouton « Imprimer les étiquettes » ci-dessous pour réessayer.';
        }
      }

      navigate(`/cycles/${cycle.id}`, {
        state: labelsPrintWarning
          ? { labelsPrintWarning }
          : undefined,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    navigate(isTestMode ? '/etiquettes' : '/');
  };

  const pageTitle = isTestMode ? 'Cycle de test' : 'Étiquettes';
  const pageSubtitle = isTestMode
    ? 'Enregistrez un cycle machine (Bowie-Dick / Hélix) sans dispositifs.'
    : 'Enregistrez un cycle de stérilisation et imprimez les étiquettes.';

  const stepTitle =
    step === 1 ? 'Informations' : step === 2 ? 'Charge' : 'Validation';
  const stepIndicator = isTestMode
    ? step === 1
      ? 'Étape 1 sur 2 — Informations'
      : 'Étape 2 sur 2 — Validation'
    : `Étape ${step} sur 3 — ${stepTitle}`;

  return (
    <section className={pageStyles.page}>
      <PageHeader
        icon={isTestMode ? FlaskConical : Tags}
        title={pageTitle}
        subtitle={pageSubtitle}
        actions={
          !isTestMode ? (
            <Link to="/etiquettes/test">
              <Button variant="secondary">Cycle de test</Button>
            </Link>
          ) : undefined
        }
      />

      <p className={styles.stepIndicator} aria-live="polite">
        {stepIndicator}
      </p>

      <Card title={stepTitle}>
        {loading ? (
          <p className={pageStyles.placeholder}>Chargement…</p>
        ) : loadError ? (
          <p className={pageStyles.placeholder}>{loadError}</p>
        ) : step === 1 ? (
          <CycleWizardStep1
            data={step1}
            operators={operators}
            sterilizers={sterilizers}
            isTestMode={isTestMode}
            selectedSterilizer={selectedSterilizer}
            maxCycleDate={todayIsoDateLocal()}
            onChange={handleStep1Change}
            onNext={goToStep2Or3}
            onCancel={handleCancel}
          />
        ) : step === 2 ? (
          <CycleWizardStep2
            devices={orderedDevices}
            quantities={quantities}
            onQuantityChange={handleQuantityChange}
            onBack={() => setStep(1)}
            onNext={() => setStep(3)}
          />
        ) : (
          <CycleWizardStep3
            cycleDate={step1.cycleDate}
            cycleNumber={step1.cycleNumber as number}
            operator={selectedOperator}
            sterilizer={selectedSterilizer}
            devices={orderedDevices}
            quantities={quantities}
            checklistValidated={checklistValidated}
            nonconformityReason={nonconformityReason}
            isTestMode={isTestMode}
            testPhotos={testPhotos}
            saving={saving}
            error={submitError}
            onChecklistChange={setChecklistValidated}
            onReasonChange={setNonconformityReason}
            onTestPhotosChange={setTestPhotos}
            onBack={() => setStep(isTestMode ? 1 : 2)}
            onSubmit={() => void handleSubmit()}
          />
        )}
      </Card>
    </section>
  );
}
