/**
 * Section « Sauvegardes automatiques » des Paramètres.
 *
 * L’export manuel reste la carte précédente. Ici : activation, dossier,
 * nombre conservé et déclenchement immédiat. Le hash `#sauvegardes`
 * amène la carte en vue, comme la section À propos.
 */

import { useEffect, useState } from 'react';
import type { BackupStatus } from '@sterio/shared';

import {
  backupNow,
  chooseBackupFolder,
  fetchBackupStatus,
  openBackupFolder,
  updateBackupSettings,
} from '../../api/backup';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import pageStyles from './ParametresPage.module.css';
import styles from './BackupSection.module.css';

function formatFrenchDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} à ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseRetainCount(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 3 || parsed > 60) {
    return null;
  }
  return parsed;
}

/**
 * Carte des sauvegardes automatiques. Les réglages ne sont écrits
 * qu’au clic sur « Enregistrer », pour éviter une valeur à moitié saisie.
 */
export function BackupSection() {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [retainText, setRetainText] = useState('10');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [folderBusy, setFolderBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [folderMessage, setFolderMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchBackupStatus()
      .then((value) => {
        if (cancelled) {
          return;
        }
        setStatus(value);
        setEnabled(value.enabled);
        setRetainText(String(value.retainCount));
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Impossible de lire les sauvegardes automatiques.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (window.location.hash !== '#sauvegardes') {
      return;
    }
    document.getElementById('sauvegardes')?.scrollIntoView({ block: 'start' });
  }, [status]);

  const retainCount = parseRetainCount(retainText);
  const busy = saving || backingUp || folderBusy;

  const applyStatus = (next: BackupStatus) => {
    setStatus(next);
    setEnabled(next.enabled);
    setRetainText(String(next.retainCount));
  };

  const handleSave = async () => {
    if (retainCount === null) {
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const next = await updateBackupSettings({ enabled, retainCount });
      applyStatus(next);
      setNotice('Réglages enregistrés.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer les réglages.');
    } finally {
      setSaving(false);
    }
  };

  const handleNow = async () => {
    setBackingUp(true);
    setError(null);
    setNotice(null);
    try {
      const next = await backupNow();
      applyStatus(next);
      if (next.lastResult === 'success') {
        setNotice('Sauvegarde enregistrée.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'La sauvegarde a échoué.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleChoose = async () => {
    setFolderBusy(true);
    setFolderMessage(null);
    setError(null);
    try {
      const next = await chooseBackupFolder();
      applyStatus(next);
      if (!next.ok && !next.cancelled && next.message) {
        setFolderMessage(next.message);
      }
    } catch (err: unknown) {
      setFolderMessage(
        err instanceof Error ? err.message : 'Impossible de choisir un dossier.',
      );
    } finally {
      setFolderBusy(false);
    }
  };

  const handleOpen = async () => {
    setFolderBusy(true);
    setFolderMessage(null);
    try {
      const result = await openBackupFolder();
      if (!result.ok && result.message) {
        setFolderMessage(result.message);
      }
    } catch (err: unknown) {
      setFolderMessage(
        err instanceof Error ? err.message : 'Impossible d’ouvrir le dossier.',
      );
    } finally {
      setFolderBusy(false);
    }
  };

  return (
    <Card title="Sauvegardes automatiques" id="sauvegardes" className={styles.anchor}>
      <div className={styles.section}>
        {error ? (
          <p className={pageStyles.error} role="alert">
            {error}
          </p>
        ) : null}
        {loading ? <p className={pageStyles.hint}>Chargement…</p> : null}
        {status ? (
          <>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
              />
              Activer les sauvegardes automatiques
            </label>

            {status.lastResult === 'failed' && status.lastErrorMessage ? (
              <p className={pageStyles.error} role="alert">
                {status.lastErrorMessage}
              </p>
            ) : null}
            {status.lastSuccessAt ? (
              <p className={pageStyles.hint}>
                Dernière sauvegarde réussie : {formatFrenchDateTime(status.lastSuccessAt)}.
              </p>
            ) : status.lastResult === 'failed' ? null : (
              <p className={pageStyles.hint}>
                Aucune sauvegarde automatique n’a encore réussi.
              </p>
            )}

            <div>
              <p className={styles.folderLabel}>Dossier</p>
              <p className={styles.path}>{status.directory || '—'}</p>
            </div>
            <div className={pageStyles.actions}>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void handleChoose()}>
                Choisir un dossier
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void handleOpen()}>
                Ouvrir le dossier
              </Button>
            </div>
            {folderMessage ? (
              <p className={pageStyles.hint} role="status">
                {folderMessage}
              </p>
            ) : null}

            <Input
              label="Nombre de sauvegardes conservées"
              type="number"
              min={3}
              max={60}
              inputMode="numeric"
              value={retainText}
              onChange={(event) => setRetainText(event.target.value)}
            />
            <p className={pageStyles.hint}>
              Lorsque ce nombre est dépassé, Stério ne supprime que les fichiers
              sterio-sauvegarde-*.zip de ce dossier.
            </p>
            {retainCount === null ? (
              <p className={pageStyles.error} role="alert">
                Indiquez un entier entre 3 et 60.
              </p>
            ) : null}

            <div className={pageStyles.actions}>
              <Button type="button" variant="secondary" disabled={busy || retainCount === null} onClick={() => void handleSave()}>
                Enregistrer
              </Button>
              <Button type="button" disabled={busy} onClick={() => void handleNow()}>
                {backingUp ? 'Sauvegarde…' : 'Sauvegarder maintenant'}
              </Button>
            </div>
            {notice ? (
              <p className={pageStyles.success} role="status">
                {notice}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Card>
  );
}
