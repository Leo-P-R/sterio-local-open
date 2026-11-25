/**
 * Bandeau « Version X disponible ».
 *
 * Il apparaît sur toutes les pages dès qu’une version plus récente est
 * connue, y compris pendant un nouveau contrôle. Hors macOS, le poste
 * répond `supported: false` : on arrête les sondages et on n’affiche rien.
 * Une erreur de lecture reste silencieuse.
 */

import { useEffect, useState } from 'react';
import { updateBannerLabel, type DesktopUpdateStatus } from '@sterio/shared';

import { fetchDesktopUpdate } from '../api/desktop';
import {
  desktopUpdateEventName,
  readDesktopUpdateEvent,
} from './update-status-event';
import styles from './UpdateBanner.module.css';

/** Premiers regards, le temps que le contrôle de démarrage réponde. */
const EARLY_POLL_MS = [3_000, 10_000] as const;

/** Ensuite, pour voir le contrôle des 24 heures sans recharger la page. */
const POLL_INTERVAL_MS = 5 * 60 * 1000;

/** Le lien du bandeau ne part que vers une page https. */
function httpsDownloadUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Interroge le poste au montage, peu après, puis toutes les cinq minutes.
 */
export function UpdateBanner() {
  const [status, setStatus] = useState<DesktopUpdateStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    let stopped = false;
    const timeouts: number[] = [];
    let interval = 0;

    const stop = (): void => {
      stopped = true;
      for (const id of timeouts) {
        window.clearTimeout(id);
      }
      if (interval !== 0) {
        window.clearInterval(interval);
        interval = 0;
      }
    };

    const apply = (next: DesktopUpdateStatus): void => {
      if (cancelled) {
        return;
      }
      setStatus(next);
      if (!next.supported) {
        stop();
      }
    };

    const load = (): void => {
      if (cancelled || stopped) {
        return;
      }
      void fetchDesktopUpdate()
        .then(apply)
        .catch(() => {
          // Silence : le bandeau ne devient pas un message d’erreur.
        });
    };

    const onManualCheck = (event: Event): void => {
      const next = readDesktopUpdateEvent(event);
      if (next) {
        apply(next);
      }
    };

    window.addEventListener(desktopUpdateEventName(), onManualCheck);
    load();
    for (const delay of EARLY_POLL_MS) {
      timeouts.push(window.setTimeout(load, delay));
    }
    interval = window.setInterval(load, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.removeEventListener(desktopUpdateEventName(), onManualCheck);
      stop();
    };
  }, []);

  if (!status || !status.availableVersion) {
    return null;
  }
  const href = httpsDownloadUrl(status.downloadPageUrl);
  if (!href) {
    return null;
  }

  return (
    <div className={styles.banner} role="status">
      <p className={styles.label}>{updateBannerLabel(status.availableVersion)}</p>
      <a className={styles.download} href={href} target="_blank" rel="noopener noreferrer">
        Télécharger
      </a>
    </div>
  );
}
