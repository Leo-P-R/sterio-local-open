/**
 * Préférence « Afficher les archivés » pour les listes catalogue.
 *
 * Persistée dans le singleton SQLite `settings` via `useUiPreferences`
 * (survit à la fermeture / réouverture de l’app).
 */

import type { UpdateUiPreferencesInput } from '@sterio/shared';

import { useUiPreferences } from './useUiPreferences';

/** Clés de module catalogue → champ settings correspondant. */
const KEY_TO_FIELD = {
  devices: 'showArchivedDevices',
  operators: 'showArchivedOperators',
  sterilizers: 'showArchivedSterilizers',
} as const;

export type ShowArchivedKey = keyof typeof KEY_TO_FIELD;

/**
 * État coché/décoché persistant pour une liste catalogue.
 *
 * @param key — identifiant stable du module (`devices` | `operators` | `sterilizers`)
 * @param defaultValue — ignoré si une valeur est déjà en cache / en base
 *   (conservé pour compatibilité d’appel ; le défaut serveur est `false`)
 */
export function useShowArchived(
  key: ShowArchivedKey,
  defaultValue = false,
): [boolean, (value: boolean) => void] {
  const { preferences, patchPreferences } = useUiPreferences();
  const field = KEY_TO_FIELD[key];
  const showArchived = preferences[field] ?? defaultValue;

  function setShowArchived(value: boolean) {
    const patch: UpdateUiPreferencesInput = { [field]: value };
    patchPreferences(patch);
  }

  return [showArchived, setShowArchived];
}
