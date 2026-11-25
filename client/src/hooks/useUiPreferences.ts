/**
 * Hook et cache des préférences UI persistées dans `settings` (SQLite).
 *
 * Charge une seule fois via `GET /api/settings`, expose un patch optimiste
 * vers `PATCH /api/settings/preferences`. En cas d’échec réseau, rollback
 * local silencieux pour ne pas bloquer le wizard ni les listes catalogue.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_UI_PREFERENCES,
  type UiPreferences,
  type UpdateUiPreferencesInput,
} from '@sterio/shared';

import { fetchSettings, patchUiPreferences } from '../api/settings';

/** Cache module-level partagé entre pages (évite N GET au changement de route). */
let cachedPreferences: UiPreferences | null = null;
let loadPromise: Promise<UiPreferences> | null = null;

/** Abonnés React à notifier quand le cache change (optimistic ou serveur). */
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Charge les préférences depuis l’API (une seule requête concurrente).
 */
function ensurePreferencesLoaded(): Promise<UiPreferences> {
  if (cachedPreferences) {
    return Promise.resolve(cachedPreferences);
  }
  if (!loadPromise) {
    loadPromise = fetchSettings()
      .then((settings) => {
        const prefs: UiPreferences = {
          lastNormalOperatorId: settings.lastNormalOperatorId,
          lastNormalSterilizerId: settings.lastNormalSterilizerId,
          lastTestOperatorId: settings.lastTestOperatorId,
          lastTestSterilizerId: settings.lastTestSterilizerId,
          showArchivedDevices: settings.showArchivedDevices,
          showArchivedOperators: settings.showArchivedOperators,
          showArchivedSterilizers: settings.showArchivedSterilizers,
          deviceOrderIds: settings.deviceOrderIds ?? [],
        };
        cachedPreferences = prefs;
        notifyListeners();
        return prefs;
      })
      .catch(() => {
        // Échec de chargement : on retombe sur les défauts sans bloquer l’UI.
        loadPromise = null;
        if (!cachedPreferences) {
          cachedPreferences = { ...DEFAULT_UI_PREFERENCES };
          notifyListeners();
        }
        return cachedPreferences!;
      });
  }
  return loadPromise;
}

/**
 * Applique un patch local puis synchronise avec le serveur.
 * Rollback silencieux si le PATCH échoue.
 */
async function applyPreferencePatch(
  partial: UpdateUiPreferencesInput,
): Promise<void> {
  const previous = cachedPreferences
    ? { ...cachedPreferences }
    : { ...DEFAULT_UI_PREFERENCES };

  const next: UiPreferences = { ...previous, ...partial };
  cachedPreferences = next;
  notifyListeners();

  try {
    const saved = await patchUiPreferences(partial);
    cachedPreferences = saved;
    notifyListeners();
  } catch {
    cachedPreferences = previous;
    notifyListeners();
  }
}

/**
 * Accès React aux préférences UI persistées.
 *
 * @returns préférences courantes, indicateur de chargement initial, et patcher
 */
export function useUiPreferences(): {
  preferences: UiPreferences;
  loading: boolean;
  patchPreferences: (partial: UpdateUiPreferencesInput) => void;
} {
  const [preferences, setPreferences] = useState<UiPreferences>(
    () => cachedPreferences ?? { ...DEFAULT_UI_PREFERENCES },
  );
  const [loading, setLoading] = useState(() => cachedPreferences === null);

  useEffect(() => {
    const onChange = () => {
      if (cachedPreferences) {
        setPreferences({ ...cachedPreferences });
        setLoading(false);
      }
    };
    listeners.add(onChange);

    void ensurePreferencesLoaded().then((prefs) => {
      setPreferences({ ...prefs });
      setLoading(false);
    });

    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const patchPreferences = useCallback((partial: UpdateUiPreferencesInput) => {
    void applyPreferencePatch(partial);
  }, []);

  return { preferences, loading, patchPreferences };
}
