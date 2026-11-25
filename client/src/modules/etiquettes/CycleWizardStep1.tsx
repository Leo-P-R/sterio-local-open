/**
 * Étape 1 — Informations du cycle (date, opérateur, stérilisateur, n° de cycle).
 */

import type { Operator, Sterilizer } from '@sterio/shared';

import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import styles from './EtiquettesPage.module.css';

export interface Step1Data {
  cycleDate: string;
  operatorId: number | '';
  sterilizerId: number | '';
  cycleNumber: number | '';
}

export interface CycleWizardStep1Props {
  data: Step1Data;
  operators: Operator[];
  sterilizers: Sterilizer[];
  isTestMode: boolean;
  /** Stérilisateur sélectionné — sert à valider le n° de cycle vs compteur. */
  selectedSterilizer: Sterilizer | undefined;
  /** Date maximale autorisée (aujourd’hui, format ISO). */
  maxCycleDate: string;
  onChange: (patch: Partial<Step1Data>) => void;
  onNext: () => void;
  onCancel: () => void;
}

/**
 * Message d’erreur si le numéro de cycle n’excède pas le compteur du stérilisateur.
 */
function cycleNumberError(
  cycleNumber: number | '',
  sterilizer: Sterilizer | undefined,
): string | null {
  if (sterilizer && cycleNumber !== '' && cycleNumber <= sterilizer.currentCycleNumber) {
    return `Le numéro de cycle doit être strictement supérieur au compteur actuel (${sterilizer.currentCycleNumber}). Pour corriger le compteur, utilisez le module Stérilisateurs.`;
  }
  return null;
}

/**
 * Formulaire de saisie des métadonnées du cycle (PRD §6.5, étape 1).
 */
export function CycleWizardStep1({
  data,
  operators,
  sterilizers,
  isTestMode,
  selectedSterilizer,
  maxCycleDate,
  onChange,
  onNext,
  onCancel,
}: CycleWizardStep1Props) {
  const cycleNumErr = cycleNumberError(data.cycleNumber, selectedSterilizer);
  const dateInFuture = data.cycleDate > maxCycleDate;

  const canContinue =
    data.cycleDate &&
    !dateInFuture &&
    data.operatorId !== '' &&
    data.sterilizerId !== '' &&
    data.cycleNumber !== '' &&
    Number(data.cycleNumber) > 0 &&
    !cycleNumErr;

  return (
    <div className={styles.wizard}>
      {isTestMode ? (
        <p className={styles.testNotice}>
          Cycle de test (Bowie-Dick / Hélix) : aucun dispositif ne sera ajouté.
          Le compteur du stérilisateur sera tout de même mis à jour.
        </p>
      ) : null}

      <div className={styles.formGrid}>
        <div className={styles.fullWidth}>
          <Input
            label="Date du cycle"
            type="date"
            max={maxCycleDate}
            value={data.cycleDate}
            onChange={(e) => onChange({ cycleDate: e.target.value })}
            hint={
              dateInFuture
                ? 'La date ne peut pas être postérieure à aujourd’hui.'
                : undefined
            }
          />
        </div>

        <label className={styles.select}>
          <span className={styles.selectLabel}>Opérateur</span>
          <select
            className={styles.selectInput}
            value={data.operatorId}
            onChange={(e) =>
              onChange({
                operatorId: e.target.value ? Number(e.target.value) : '',
              })
            }
          >
            <option value="">Sélectionner…</option>
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.name}
              </option>
            ))}
          </select>
        </label>

        <label className={styles.select}>
          <span className={styles.selectLabel}>Stérilisateur</span>
          <select
            className={styles.selectInput}
            value={data.sterilizerId}
            onChange={(e) =>
              onChange({
                sterilizerId: e.target.value ? Number(e.target.value) : '',
              })
            }
          >
            <option value="">Sélectionner…</option>
            {sterilizers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.shortCode})
              </option>
            ))}
          </select>
        </label>

        <div className={styles.fullWidth}>
          <Input
            label="Numéro de cycle"
            type="number"
            min={1}
            value={data.cycleNumber}
            onChange={(e) =>
              onChange({
                cycleNumber: e.target.value ? Number(e.target.value) : '',
              })
            }
            hint={
              cycleNumErr ??
              'Pré-rempli à compteur + 1 ; modifiable pour rattraper un décalage machine.'
            }
          />
        </div>
      </div>

      <div className={styles.actions}>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
        <Button onClick={onNext} disabled={!canContinue}>
          Continuer
        </Button>
      </div>
    </div>
  );
}
