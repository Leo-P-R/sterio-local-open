/**
 * Prévenir le bandeau qu’un contrôle manuel vient de répondre.
 *
 * Le bandeau et À propos ne partagent pas d’état React : la page Paramètres
 * est plus bas dans l’arbre. Un événement de fenêtre suffit, sans stockage
 * dans le navigateur (R8).
 */

import type { DesktopUpdateStatus } from '@sterio/shared';

const DESKTOP_UPDATE_EVENT = 'sterio-desktop-update';

function isUpdateState(value: unknown): value is DesktopUpdateStatus['state'] {
  return (
    value === 'unsupported' ||
    value === 'pending' ||
    value === 'current' ||
    value === 'available' ||
    value === 'unavailable'
  );
}

/** Reconnaît le corps renvoyé par `/api/desktop/update`. */
export function isDesktopUpdateStatus(value: unknown): value is DesktopUpdateStatus {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<DesktopUpdateStatus>;
  return (
    typeof candidate.supported === 'boolean' &&
    (candidate.availableVersion === null || typeof candidate.availableVersion === 'string') &&
    typeof candidate.downloadPageUrl === 'string' &&
    isUpdateState(candidate.state)
  );
}

/** Le bandeau relit cet état sans attendre son prochain sondage. */
export function publishDesktopUpdate(status: DesktopUpdateStatus): void {
  window.dispatchEvent(new CustomEvent<DesktopUpdateStatus>(DESKTOP_UPDATE_EVENT, { detail: status }));
}

/** `null` si l’événement n’est pas un état de mise à jour. */
export function readDesktopUpdateEvent(event: Event): DesktopUpdateStatus | null {
  if (!(event instanceof CustomEvent) || !isDesktopUpdateStatus(event.detail)) {
    return null;
  }
  return event.detail;
}

export function desktopUpdateEventName(): string {
  return DESKTOP_UPDATE_EVENT;
}
