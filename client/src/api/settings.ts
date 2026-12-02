/**
 * Client API — paramètres applicatifs (étiquettes + préférences UI).
 */

import type {
  AppSettings,
  LabelCodeType,
  LabelDimensions,
  LabelLayout,
  UiPreferences,
  UpdateSettingsInput,
  UpdateUiPreferencesInput,
} from '@sterio/shared';

import { requestJson } from './request';

/** Charge les paramètres complets (étiquettes + préférences UI). */
export function fetchSettings(): Promise<AppSettings> {
  return requestJson<AppSettings>('/api/settings');
}

/**
 * Enregistre dimensions et type de code (garde-fous validés côté serveur).
 * Ne touche pas aux préférences UI.
 */
export function updateSettings(
  input: UpdateSettingsInput,
): Promise<LabelDimensions> {
  return requestJson<LabelDimensions>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/**
 * Met à jour partiellement les préférences UI (wizard + « Afficher les archivés »).
 */
export function patchUiPreferences(
  input: UpdateUiPreferencesInput,
): Promise<UiPreferences> {
  return requestJson<UiPreferences>('/api/settings/preferences', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

/**
 * Mise en page de l’étiquette d’exemple pour la taille et le type saisis.
 * `signal` permet d’abandonner l’appel quand la saisie change avant la réponse.
 */
export function fetchLabelLayout(
  widthMm: number,
  heightMm: number,
  codeType: LabelCodeType,
  signal?: AbortSignal,
): Promise<LabelLayout> {
  const params = new URLSearchParams({
    widthMm: String(widthMm),
    heightMm: String(heightMm),
    codeType,
  });
  return requestJson<LabelLayout>(`/api/settings/label-layout?${params.toString()}`, {
    signal,
  });
}

/**
 * URL de l’aperçu PNG du symbole (route binaire, pas de `requestJson`).
 * Le paramètre `type` pilote le rendu côté serveur avant enregistrement.
 */
export function labelCodePreviewUrl(type: LabelCodeType): string {
  return `/api/settings/code-preview.png?type=${encodeURIComponent(type)}`;
}
