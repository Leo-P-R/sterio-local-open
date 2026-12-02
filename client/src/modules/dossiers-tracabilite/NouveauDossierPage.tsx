/**
 * Wizard de création d’un dossier de traçabilité (PRD §6.7).
 *
 * Étape 1 : autocomplete exemplaires (unique_id + nom dispositif).
 * Étape 2 : identité patient + génération PDF.
 */

import { useEffect, useRef, useState } from 'react';
import { FolderPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { SterilizedInstanceSearchHit } from '@sterio/shared';

import { openForPrint } from '../../api/print';
import { searchSterilizedInstances } from '../../api/sterilized-instances';
import {
  createTraceabilityDossier,
  downloadTraceabilityDossierPdf,
} from '../../api/traceability-dossiers';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Input } from '../../components/Input';
import { PageHeader } from '../../components/PageHeader';
import { formatDateFr } from '../../utils/display';
import pageStyles from '../page.module.css';
import styles from './DossiersTracabilite.module.css';

/** Délai debounce de l’autocomplete (ms). */
const SEARCH_DEBOUNCE_MS = 250;

/**
 * Parcours one-shot : sélection → patient → génération.
 */
export function NouveauDossierPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2>(1);

  // --- Étape 1 : sélection ---
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<SterilizedInstanceSearchHit[]>(
    [],
  );
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SterilizedInstanceSearchHit[]>([]);
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blurCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // --- Étape 2 : patient ---
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    setSearching(true);
    debounceRef.current = setTimeout(() => {
      void (async () => {
        try {
          const hits = await searchSterilizedInstances(trimmed);
          // Masque les déjà sélectionnés dans les suggestions.
          const selectedIds = new Set(selected.map((s) => s.uniqueId));
          setSuggestions(hits.filter((h) => !selectedIds.has(h.uniqueId)));
          setSearchError(null);
        } catch (err) {
          setSuggestions([]);
          setSearchError(
            err instanceof Error ? err.message : 'Recherche impossible.',
          );
        } finally {
          setSearching(false);
        }
      })();
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, selected]);

  const addHit = (hit: SterilizedInstanceSearchHit) => {
    if (selected.some((s) => s.uniqueId === hit.uniqueId)) {
      setDupWarning(
        `L’identifiant « ${hit.uniqueId} » est déjà dans la sélection.`,
      );
      return;
    }
    setDupWarning(null);
    setSelected((prev) => [...prev, hit]);
    setQuery('');
    setSuggestions([]);
    setShowSuggestions(false);
  };

  const removeHit = (uniqueId: string) => {
    setSelected((prev) => prev.filter((s) => s.uniqueId !== uniqueId));
    setDupWarning(null);
  };

  const handleGenerate = async () => {
    setFormError(null);
    if (!lastName.trim() || !firstName.trim() || !birthDate.trim()) {
      setFormError('Renseignez le nom, le prénom et la date de naissance.');
      return;
    }
    if (selected.length === 0) {
      setFormError('Sélectionnez au moins un exemplaire.');
      return;
    }

    setSaving(true);
    try {
      const dossier = await createTraceabilityDossier({
        patientLastName: lastName.trim(),
        patientFirstName: firstName.trim(),
        patientBirthDate: birthDate.trim(),
        uniqueIds: selected.map((s) => s.uniqueId),
      });
      // Le dossier existe déjà : l’erreur porte sur le PDF, pas sur la création.
      let pdfDelivery: 'opened' | 'save' = 'opened';
      let recording = false;
      try {
        pdfDelivery = await openForPrint('dossier', dossier.id);
        if (pdfDelivery === 'save') {
          recording = true;
          await downloadTraceabilityDossierPdf(dossier.id, dossier.dossierCode);
        }
      } catch (fileErr) {
        setFormError(
          fileErr instanceof Error && fileErr.message.trim() !== ''
            ? fileErr.message
            : recording
              ? 'Enregistrement impossible.'
              : 'Impression impossible.',
        );
        return;
      }
      navigate('/dossiers-tracabilite', {
        state: { createdCode: dossier.dossierCode, pdfDelivery },
      });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Création du dossier impossible.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={pageStyles.page}>
      <PageHeader
        icon={FolderPlus}
        title="Nouveau dossier"
        subtitle="Sélectionnez les exemplaires stérilisés, puis renseignez le patient pour générer le PDF."
      />

      <div className={styles.steps} aria-label="Étapes">
        <span className={step === 1 ? styles.stepActive : undefined}>
          1. Exemplaires
        </span>
        <span aria-hidden="true">→</span>
        <span className={step === 2 ? styles.stepActive : undefined}>
          2. Patient &amp; génération
        </span>
      </div>

      {step === 1 ? (
        <Card>
          <div className={styles.searchWrap}>
            <Input
              label="Rechercher un exemplaire"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowSuggestions(true);
                setDupWarning(null);
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => {
                blurCloseRef.current = setTimeout(
                  () => setShowSuggestions(false),
                  150,
                );
              }}
              placeholder="Identifiant ou nom du dispositif…"
              autoComplete="off"
              aria-autocomplete="list"
            />
            {searching ? (
              <p className={pageStyles.placeholder}>Recherche…</p>
            ) : null}
            {searchError ? <p className={styles.error}>{searchError}</p> : null}
            {dupWarning ? <p className={styles.warning}>{dupWarning}</p> : null}

            {showSuggestions && suggestions.length > 0 ? (
              <ul className={styles.suggestions} role="listbox">
                {suggestions.map((hit) => (
                  <li key={hit.id} role="option">
                    <button
                      type="button"
                      className={styles.suggestionBtn}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => addHit(hit)}
                    >
                      <span className={styles.suggestionId}>{hit.uniqueId}</span>
                      <span className={styles.suggestionMeta}>
                        {hit.deviceNameFrozen} · cycle {hit.cycleNumber} (
                        {formatDateFr(hit.cycleDate)}) · {hit.sterilizerShortCode}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {selected.length === 0 ? (
            <p className={pageStyles.placeholder}>
              Aucun exemplaire sélectionné. Tapez au moins 2 caractères pour
              afficher des suggestions.
            </p>
          ) : (
            <ul className={styles.selectedList}>
              {selected.map((hit) => (
                <li key={hit.uniqueId} className={styles.selectedItem}>
                  <div className={styles.selectedInfo}>
                    <strong>{hit.uniqueId}</strong>
                    <span className={styles.suggestionMeta}>
                      {hit.deviceNameFrozen} · DLU {formatDateFr(hit.dluDateFrozen)}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    onClick={() => removeHit(hit.uniqueId)}
                  >
                    Retirer
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className={styles.formActions}>
            <Button
              variant="secondary"
              onClick={() => navigate('/dossiers-tracabilite')}
            >
              Annuler
            </Button>
            <Button
              disabled={selected.length === 0}
              onClick={() => setStep(2)}
            >
              Continuer
            </Button>
          </div>
        </Card>
      ) : (
        <Card>
          <div className={styles.formGrid}>
            <Input
              label="Nom"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
              autoComplete="family-name"
            />
            <Input
              label="Prénom"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
              autoComplete="given-name"
            />
            <Input
              label="Date de naissance"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              required
            />
          </div>

          <div className={styles.recap}>
            <h2 className={styles.recapTitle}>
              Exemplaires sélectionnés ({selected.length})
            </h2>
            <ul className={styles.selectedList}>
              {selected.map((hit) => (
                <li key={hit.uniqueId} className={styles.selectedItem}>
                  <div className={styles.selectedInfo}>
                    <strong>{hit.uniqueId}</strong>
                    <span className={styles.suggestionMeta}>
                      {hit.deviceNameFrozen}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {formError ? <p className={styles.error}>{formError}</p> : null}

          <div className={styles.formActions}>
            <Button
              variant="secondary"
              onClick={() => setStep(1)}
              disabled={saving}
            >
              Retour
            </Button>
            <Button onClick={() => void handleGenerate()} disabled={saving}>
              {saving ? 'Génération…' : 'Générer le dossier'}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
