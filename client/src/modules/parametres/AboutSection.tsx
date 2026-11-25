/**
 * Section « À propos » des Paramètres (jalon L2).
 *
 * Version de l’application, système, licence AGPL-3.0, lien vers le code
 * source et emplacement des données. Le bouton demande au poste d’ouvrir
 * le dossier : dans le navigateur, le serveur répond que ce n’est pas possible.
 *
 * Sur macOS, un second bouton relance la vérification de version. Ailleurs,
 * y compris dans le navigateur de développement, il n’est pas affiché.
 */

import { useEffect, useState } from 'react';
import type { DesktopAbout } from '@sterio/shared';

import { checkDesktopUpdate, fetchDesktopAbout, fetchDesktopUpdate, openDesktopFolder } from '../../api/desktop';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { publishDesktopUpdate } from '../../layout/update-status-event';
import styles from './AboutSection.module.css';
import pageStyles from './ParametresPage.module.css';

/**
 * Affiche l’identité du poste et permet d’ouvrir le dossier des données.
 */
export function AboutSection() {
  const [about, setAbout] = useState<DesktopAbout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openMessage, setOpenMessage] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  /** Vrai seulement dans l’application macOS, pas dans le navigateur. */
  const [updatesSupported, setUpdatesSupported] = useState(false);
  const [checking, setChecking] = useState(false);
  const [upToDate, setUpToDate] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchDesktopAbout()
      .then((value) => {
        if (!cancelled) {
          setAbout(value);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Impossible de lire les informations du poste.',
          );
        }
      });
    void fetchDesktopUpdate()
      .then((status) => {
        if (!cancelled) {
          setUpdatesSupported(status.supported);
        }
      })
      .catch(() => {
        // Silence : sans réponse, le bouton de mise à jour reste absent.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (window.location.hash !== '#a-propos') {
      return;
    }
    document.getElementById('a-propos')?.scrollIntoView({ block: 'start' });
  }, [about]);

  const handleCheckUpdates = async () => {
    setChecking(true);
    setUpToDate(false);
    try {
      const status = await checkDesktopUpdate();
      publishDesktopUpdate(status);
      setUpdatesSupported(status.supported);
      setUpToDate(status.state === 'current');
    } catch {
      // Échec HTTP inattendu : le bouton redevient disponible, sans alerte.
      setUpToDate(false);
    } finally {
      setChecking(false);
    }
  };

  const handleOpenData = async () => {
    setOpening(true);
    setOpenMessage(null);
    try {
      const result = await openDesktopFolder('data');
      if (!result.ok && result.message) {
        setOpenMessage(result.message);
      }
    } catch (err: unknown) {
      setOpenMessage(
        err instanceof Error ? err.message : 'Impossible d’ouvrir le dossier.',
      );
    } finally {
      setOpening(false);
    }
  };

  return (
    <Card title="À propos" id="a-propos">
      {error ? (
        <p className={pageStyles.error} role="alert">
          {error}
        </p>
      ) : null}
      {!about && !error ? <p className={pageStyles.hint}>Chargement…</p> : null}
      {about ? (
        <div className={styles.about}>
          <dl className={styles.facts}>
            <dt>Version</dt>
            <dd>{about.appVersion}</dd>
            <dt>Système</dt>
            <dd>{about.platformLabel}</dd>
            <dt>Licence</dt>
            <dd>AGPL-3.0 — le code peut être lu, modifié et partagé.</dd>
            <dt>Code source</dt>
            <dd>
              <a
                className={styles.link}
                href={about.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {about.sourceUrl}
              </a>
            </dd>
            <dt>Données</dt>
            <dd className={styles.path}>{about.dataDir || '—'}</dd>
          </dl>
          <p className={styles.hint}>
            Les données de ce cabinet restent dans ce dossier, sur cet ordinateur.
          </p>
          <div className={pageStyles.actions}>
            <Button type="button" variant="secondary" disabled={opening} onClick={() => void handleOpenData()}>
              {opening ? 'Ouverture…' : 'Ouvrir le dossier des données'}
            </Button>
            {about.platform === 'darwin' && updatesSupported ? (
              <Button
                type="button"
                variant="secondary"
                disabled={checking}
                aria-busy={checking}
                onClick={() => void handleCheckUpdates()}
              >
                {checking ? 'Vérification…' : 'Vérifier les mises à jour'}
              </Button>
            ) : null}
          </div>
          {openMessage ? (
            <p className={pageStyles.hint} role="status">
              {openMessage}
            </p>
          ) : null}
          {upToDate ? (
            <p className={pageStyles.hint} role="status">
              Vous avez la dernière version.
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
