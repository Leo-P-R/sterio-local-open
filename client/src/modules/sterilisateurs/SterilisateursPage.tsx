/**
 * Page Stérilisateurs — paramétrage des autoclaves (PRD §6.3, jalon M2).
 *
 * Liste, création/édition avec compteur de cycle corrigeable, archivage.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Gauge } from 'lucide-react';
import type { Sterilizer } from '@sterio/shared';

import {
  archiveSterilizer,
  createSterilizer,
  fetchSterilizers,
  unarchiveSterilizer,
  updateSterilizer,
} from '../../api/sterilizers';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import listStyles from '../../components/EntityList.module.css';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { SortableHeader } from '../../components/SortableHeader';
import { useShowArchived } from '../../hooks/useShowArchived';
import {
  filterBySearch,
  sortItems,
  toggleSortDirection,
  type SortDirection,
} from '../../utils/list';
import { parseStrictInteger } from '../../utils/validation';
import pageStyles from '../page.module.css';

type SortKey = 'name' | 'shortCode' | 'currentCycleNumber';

interface SterilizerFormState {
  name: string;
  currentCycleNumber: string;
}

const EMPTY_FORM: SterilizerFormState = {
  name: '',
  currentCycleNumber: '0',
};

export function SterilisateursPage() {
  const [sterilizers, setSterilizers] = useState<Sterilizer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useShowArchived('sterilizers');
  const [sortKey, setSortKey] = useState<SortKey>('shortCode');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSterilizer, setEditingSterilizer] = useState<Sterilizer | null>(null);
  const [form, setForm] = useState<SterilizerFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSterilizers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSterilizers();
      setSterilizers(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossible de charger les stérilisateurs.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSterilizers();
  }, [loadSterilizers]);

  const visibleSterilizers = useMemo(() => {
    const base = showArchived
      ? sterilizers
      : sterilizers.filter((s) => !s.archived);
    const searched = filterBySearch(base, search, (s) =>
      `${s.name} ${s.shortCode} ${s.currentCycleNumber}`,
    );
    return sortItems(
      searched,
      (s) => {
        if (sortKey === 'currentCycleNumber') return s.currentCycleNumber;
        return s[sortKey];
      },
      sortDirection,
    );
  }, [sterilizers, showArchived, search, sortKey, sortDirection]);

  const openCreateModal = () => {
    setEditingSterilizer(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (sterilizer: Sterilizer) => {
    setEditingSterilizer(sterilizer);
    setForm({
      name: sterilizer.name,
      currentCycleNumber: String(sterilizer.currentCycleNumber),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (!saving) {
      setModalOpen(false);
    }
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection(toggleSortDirection(sortDirection));
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!form.name.trim()) {
      setFormError('Le nom est requis.');
      return;
    }

    const parsedCounter = parseStrictInteger(form.currentCycleNumber);
    if (!parsedCounter.ok) {
      setFormError('Le compteur doit être un entier supérieur ou égal à 0.');
      return;
    }
    if (parsedCounter.value < 0) {
      setFormError('Le compteur doit être un entier supérieur ou égal à 0.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        currentCycleNumber: parsedCounter.value,
      };
      if (editingSterilizer) {
        await updateSterilizer(editingSterilizer.id, payload);
      } else {
        await createSterilizer(payload);
      }
      setModalOpen(false);
      await loadSterilizers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (sterilizer: Sterilizer) => {
    setError(null);
    try {
      if (sterilizer.archived) {
        await unarchiveSterilizer(sterilizer.id);
      } else {
        await archiveSterilizer(sterilizer.id);
      }
      await loadSterilizers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible.');
    }
  };

  return (
    <section className={pageStyles.page}>
      <PageHeader
        icon={Gauge}
        title="Stérilisateurs"
        subtitle="Configurez vos autoclaves et leurs compteurs de cycle."
      />

      <Card>
        <div className={listStyles.toolbar}>
          <div className={listStyles.search}>
            <Input
              label="Rechercher"
              placeholder="Nom, code, compteur…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <label className={listStyles.checkboxLabel}>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Afficher les archivés
          </label>
          <Button type="button" onClick={openCreateModal}>
            Nouveau stérilisateur
          </Button>
        </div>

        {error ? <p className={listStyles.error}>{error}</p> : null}

        {loading ? (
          <p className={listStyles.empty}>Chargement…</p>
        ) : visibleSterilizers.length === 0 ? (
          <p className={listStyles.empty}>
            {search.trim()
              ? 'Aucun stérilisateur ne correspond à la recherche.'
              : 'Aucun stérilisateur enregistré.'}
          </p>
        ) : (
          <div className={listStyles.tableWrap}>
            <table className={listStyles.table}>
              <thead>
                <tr>
                  <SortableHeader
                    label="Code"
                    sortKey="shortCode"
                    activeSortKey={sortKey}
                    direction={sortDirection}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label="Nom"
                    sortKey="name"
                    activeSortKey={sortKey}
                    direction={sortDirection}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label="Cycle actuel"
                    sortKey="currentCycleNumber"
                    activeSortKey={sortKey}
                    direction={sortDirection}
                    onSort={handleSort}
                  />
                  <th className={listStyles.th}>État</th>
                  <th className={listStyles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleSterilizers.map((sterilizer) => (
                  <tr
                    key={sterilizer.id}
                    className={
                      sterilizer.archived ? listStyles.rowArchived : undefined
                    }
                  >
                    <td
                      className={`${listStyles.td} ${listStyles.nameCell}`}
                      data-label="Code"
                    >
                      {sterilizer.shortCode}
                    </td>
                    <td className={listStyles.td} data-label="Nom">
                      {sterilizer.name}
                    </td>
                    <td className={listStyles.td} data-label="Compteur">
                      {sterilizer.currentCycleNumber}
                    </td>
                    <td className={listStyles.td} data-label="État">
                      {sterilizer.archived ? (
                        <Badge variant="archived">Archivé</Badge>
                      ) : (
                        <Badge variant="active">Actif</Badge>
                      )}
                    </td>
                    <td className={listStyles.td} data-label="Actions">
                      <div className={listStyles.actions}>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => openEditModal(sterilizer)}
                        >
                          Modifier
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void handleArchiveToggle(sterilizer)}
                        >
                          {sterilizer.archived ? 'Réactiver' : 'Archiver'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {modalOpen ? (
        <Modal
          title={
            editingSterilizer
              ? 'Modifier le stérilisateur'
              : 'Nouveau stérilisateur'
          }
          onClose={closeModal}
          footer={
            <>
              <Button type="button" variant="ghost" onClick={closeModal} disabled={saving}>
                Annuler
              </Button>
              <Button type="button" onClick={() => void handleSubmit()} disabled={saving}>
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
            </>
          }
        >
          {editingSterilizer ? (
            <Input
              label="Code court"
              value={editingSterilizer.shortCode}
              readOnly
              hint="Attribué automatiquement à la création — non modifiable."
            />
          ) : null}
          <Input
            label="Nom"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Ex. Autoclave Melag B"
            hint={
              editingSterilizer
                ? 'Apparaîtra modifié pour les cycles futurs ET passés.'
                : undefined
            }
            autoFocus
          />
          <Input
            label="Numéro du cycle actuel"
            type="number"
            min={0}
            step={1}
            value={form.currentCycleNumber}
            onChange={(e) =>
              setForm((f) => ({ ...f, currentCycleNumber: e.target.value }))
            }
            hint="Dernier cycle réalisé sur la machine (entier ≥ 0). Corrigeable à tout moment."
          />
          {formError ? <p className={listStyles.error}>{formError}</p> : null}
        </Modal>
      ) : null}
    </section>
  );
}
