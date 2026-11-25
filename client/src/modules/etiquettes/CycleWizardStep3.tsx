/**
 * Étape 3 — Récapitulatif, checklist de conformité et validation du cycle.
 */

import { CONFORMITY_CHECKLIST_POINTS } from '@sterio/shared';
import type { Device, Operator, Sterilizer } from '@sterio/shared';

import { Button } from '../../components/Button';
import { displayCategory, formatDateFr } from '../../utils/display';
import styles from './EtiquettesPage.module.css';

export interface CycleWizardStep3Props {
  cycleDate: string;
  cycleNumber: number;
  operator: Operator | undefined;
  sterilizer: Sterilizer | undefined;
  devices: Device[];
  quantities: Record<number, number>;
  checklistValidated: boolean;
  nonconformityReason: string;
  isTestMode: boolean;
  /** Fichiers sélectionnés pour la photo du test (parcours test uniquement). */
  testPhotos?: File[];
  saving: boolean;
  error: string | null;
  onChecklistChange: (checked: boolean) => void;
  onReasonChange: (reason: string) => void;
  /** Mise à jour des photos de test sélectionnées avant validation. */
  onTestPhotosChange?: (files: File[]) => void;
  onBack: () => void;
  onSubmit: () => void;
}

/**
 * Récapitulatif complet et validation conforme / non conforme / test (PRD §6.5, étape 3).
 */
export function CycleWizardStep3({
  cycleDate,
  cycleNumber,
  operator,
  sterilizer,
  devices,
  quantities,
  checklistValidated,
  nonconformityReason,
  isTestMode,
  testPhotos = [],
  saving,
  error,
  onChecklistChange,
  onReasonChange,
  onTestPhotosChange,
  onBack,
  onSubmit,
}: CycleWizardStep3Props) {
  const chargeLines = devices
    .filter((d) => (quantities[d.id] ?? 0) > 0)
    .map((d) => ({
      device: d,
      quantity: quantities[d.id] ?? 0,
    }));

  const totalDevices = chargeLines.reduce((sum, line) => sum + line.quantity, 0);

  const canSubmitNonConforme =
    !checklistValidated && nonconformityReason.trim().length > 0 && !saving;
  const canSubmitConforme = checklistValidated && !saving;
  const canSubmitTest = isTestMode && !saving;

  return (
    <div className={styles.wizard}>
      <div className={styles.recapSection}>
        <div className={styles.recapRow}>
          <span className={styles.recapLabel}>Date</span>
          <span className={styles.recapValue}>{formatDateFr(cycleDate)}</span>
        </div>
        <div className={styles.recapRow}>
          <span className={styles.recapLabel}>Opérateur</span>
          <span className={styles.recapValue}>{operator?.name ?? '—'}</span>
        </div>
        <div className={styles.recapRow}>
          <span className={styles.recapLabel}>Stérilisateur</span>
          <span className={styles.recapValue}>
            {sterilizer ? `${sterilizer.name} (${sterilizer.shortCode})` : '—'}
          </span>
        </div>
        <div className={styles.recapRow}>
          <span className={styles.recapLabel}>N° de cycle</span>
          <span className={styles.recapValue}>{cycleNumber}</span>
        </div>
      </div>

      {!isTestMode && chargeLines.length > 0 ? (
        <>
          <h3 className={styles.checklistTitle}>Charge</h3>
          <table className={styles.chargeTable}>
            <thead>
              <tr>
                <th>Dispositif</th>
                <th>Catégorie</th>
                <th>Quantité</th>
              </tr>
            </thead>
            <tbody>
              {chargeLines.map(({ device, quantity }) => (
                <tr key={device.id}>
                  <td>{device.name}</td>
                  <td>{displayCategory(device.category)}</td>
                  <td>{quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className={styles.recapRow} style={{ marginTop: '0.75rem' }}>
            <span className={styles.recapLabel}>Total</span>
            <span className={styles.recapValue}>
              {totalDevices} dispositif{totalDevices !== 1 ? 's' : ''}
            </span>
          </div>
        </>
      ) : null}

      {isTestMode ? (
        <>
          <p className={styles.testNotice}>
            Ce cycle de test sera enregistré sans dispositifs. Vous pouvez déposer
            la photo du test ci-dessous (optionnel — vous pourrez aussi le faire
            ensuite sur la fiche du cycle).
          </p>
          <div className={styles.testPhotoBlock}>
            <label className={styles.textareaLabel} htmlFor="test-photo-input">
              Photo du test (JPG, PNG ou PDF)
            </label>
            <input
              id="test-photo-input"
              type="file"
              accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf"
              multiple
              onChange={(e) =>
                onTestPhotosChange?.(e.target.files ? Array.from(e.target.files) : [])
              }
            />
            {testPhotos.length > 0 ? (
              <p className={styles.testPhotoHint}>
                {testPhotos.length} fichier{testPhotos.length > 1 ? 's' : ''}{' '}
                sélectionné{testPhotos.length > 1 ? 's' : ''} :{' '}
                {testPhotos.map((f) => f.name).join(', ')}
              </p>
            ) : (
              <p className={styles.testPhotoHint}>
                Aucun fichier sélectionné — l’enregistrement reste possible.
              </p>
            )}
          </div>
        </>
      ) : (
        <div className={styles.checklist}>
          <p className={styles.checklistTitle}>Checklist de conformité</p>
          <ol className={styles.checklistPoints}>
            {CONFORMITY_CHECKLIST_POINTS.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ol>
          <label className={styles.checklistGlobal}>
            <input
              type="checkbox"
              checked={checklistValidated}
              onChange={(e) => onChecklistChange(e.target.checked)}
            />
            <span>Je confirme que les 5 points ci-dessus sont respectés</span>
          </label>
        </div>
      )}

      {!isTestMode && !checklistValidated ? (
        <label className={styles.textarea}>
          <span className={styles.textareaLabel}>Motif de non-conformité (requis)</span>
          <textarea
            className={styles.textareaInput}
            value={nonconformityReason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="Décrivez la raison de la non-conformité…"
            rows={4}
          />
        </label>
      ) : null}

      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.actions}>
        <Button variant="secondary" onClick={onBack} disabled={saving}>
          Retour
        </Button>
        {isTestMode ? (
          <Button onClick={onSubmit} disabled={!canSubmitTest}>
            {saving ? 'Enregistrement…' : 'Enregistrer le cycle de test'}
          </Button>
        ) : checklistValidated ? (
          <Button onClick={onSubmit} disabled={!canSubmitConforme}>
            {saving ? 'Enregistrement…' : 'Valider le cycle'}
          </Button>
        ) : (
          <Button
            variant="secondary"
            onClick={onSubmit}
            disabled={!canSubmitNonConforme}
          >
            {saving ? 'Enregistrement…' : 'Enregistrer comme non conforme'}
          </Button>
        )}
      </div>
    </div>
  );
}
