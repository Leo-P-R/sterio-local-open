/**
 * Étape 2 — Composition de la charge (dispositifs actifs avec compteurs +/−).
 */

import { useMemo, useState } from 'react';
import type { Device } from '@sterio/shared';
import {
  MAX_CYCLE_ITEM_LINES,
  MAX_CYCLE_ITEM_QUANTITY,
  MAX_CYCLE_TOTAL_DEVICES,
} from '@sterio/shared';

import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { displayCategory } from '../../utils/display';
import { filterBySearch } from '../../utils/list';
import styles from './EtiquettesPage.module.css';

export interface CycleWizardStep2Props {
  devices: Device[];
  quantities: Record<number, number>;
  onQuantityChange: (deviceId: number, quantity: number) => void;
  onBack: () => void;
  onNext: () => void;
}

/**
 * Liste recherchable des dispositifs actifs avec compteurs de quantité (PRD §6.5, étape 2).
 */
export function CycleWizardStep2({
  devices,
  quantities,
  onQuantityChange,
  onBack,
  onNext,
}: CycleWizardStep2Props) {
  const [search, setSearch] = useState('');

  const filteredDevices = useMemo(
    () =>
      filterBySearch(devices, search, (d) => `${d.name} ${d.category}`),
    [devices, search],
  );

  const totalDevices = useMemo(
    () => Object.values(quantities).reduce((sum, qty) => sum + qty, 0),
    [quantities],
  );

  const activeLines = useMemo(
    () => Object.values(quantities).filter((qty) => qty > 0).length,
    [quantities],
  );

  const atTotalLimit = totalDevices >= MAX_CYCLE_TOTAL_DEVICES;
  const atLinesLimit = activeLines >= MAX_CYCLE_ITEM_LINES;

  return (
    <div className={styles.wizard}>
      <p className={styles.limitsHint}>
        Indiquez les dispositifs stérilisés
      </p>

      <div className={styles.searchRow}>
        <Input
          label="Rechercher un dispositif"
          type="search"
          placeholder="Nom ou catégorie…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {filteredDevices.length === 0 ? (
        <p className={styles.emptyState}>
          {devices.length === 0
            ? 'Aucun dispositif actif. Ajoutez-en dans le module Dispositifs.'
            : 'Aucun résultat pour cette recherche.'}
        </p>
      ) : (
        <div className={styles.deviceList}>
          {filteredDevices.map((device) => {
            const qty = quantities[device.id] ?? 0;
            return (
              <div key={device.id} className={styles.deviceRow}>
                <div className={styles.deviceInfo}>
                  <span className={styles.deviceName}>{device.name}</span>
                  <span className={styles.deviceMeta}>
                    {device.category.trim()
                      ? `${displayCategory(device.category)} — DLU ${device.dluDays} j`
                      : `DLU ${device.dluDays} j`}
                  </span>
                </div>
                <div className={styles.quantityControl}>
                  <button
                    type="button"
                    className={styles.qtyButton}
                    aria-label={`Retirer un ${device.name}`}
                    disabled={qty <= 0}
                    onClick={() => onQuantityChange(device.id, qty - 1)}
                  >
                    −
                  </button>
                  <span className={styles.qtyValue} aria-live="polite">
                    {qty}
                  </span>
                  <button
                    type="button"
                    className={styles.qtyButton}
                    aria-label={`Ajouter un ${device.name}`}
                    disabled={
                      qty >= MAX_CYCLE_ITEM_QUANTITY ||
                      atTotalLimit ||
                      (qty === 0 && atLinesLimit)
                    }
                    onClick={() => onQuantityChange(device.id, qty + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className={styles.totalBanner}>
        <span>Total de la charge</span>
        <span>
          {totalDevices} dispositif{totalDevices !== 1 ? 's' : ''}
        </span>
      </div>

      <div className={styles.actions}>
        <Button variant="secondary" onClick={onBack}>
          Retour
        </Button>
        <Button onClick={onNext} disabled={totalDevices < 1}>
          Continuer
        </Button>
      </div>
    </div>
  );
}
