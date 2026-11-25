/**
 * Page Opérateurs — liste des personnes réalisant les stérilisations (PRD §6.4, jalon M2).
 *
 * Ajout, renommage et archivage avec distinction visuelle actifs/archivés.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import type { Operator } from '@sterio/shared';

import {
  archiveOperator,
  createOperator,
  fetchOperators,
  unarchiveOperator,
  updateOperator,
} from '../../api/operators';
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
import pageStyles from '../page.module.css';

interface OperatorFormState {
  name: string;
}

const EMPTY_FORM: OperatorFormState = { name: '' };

type SortKey = 'name';

export function OperateursPage() {
  const [operators, setOperators] = useState<Operator[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useShowArchived('operators');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOperator, setEditingOperator] = useState<Operator | null>(null);
  const [form, setForm] = useState<OperatorFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadOperators = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOperators();
      setOperators(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les opérateurs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOperators();
  }, [loadOperators]);

  const visibleOperators = useMemo(() => {
    const base = showArchived ? operators : operators.filter((o) => !o.archived);
    const searched = filterBySearch(base, search, (o) => o.name);
    return sortItems(searched, (o) => o.name, sortDirection);
  }, [operators, showArchived, search, sortDirection]);

  const openCreateModal = () => {
    setEditingOperator(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (operator: Operator) => {
    setEditingOperator(operator);
    setForm({ name: operator.name });
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (!saving) {
      setModalOpen(false);
    }
  };

  const handleSort = (_key: SortKey) => {
    setSortDirection(toggleSortDirection(sortDirection));
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!form.name.trim()) {
      setFormError('Le nom est requis.');
      return;
    }

    setSaving(true);
    try {
      const payload = { name: form.name.trim() };
      if (editingOperator) {
        await updateOperator(editingOperator.id, payload);
      } else {
        await createOperator(payload);
      }
      setModalOpen(false);
      await loadOperators();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (operator: Operator) => {
    setError(null);
    try {
      if (operator.archived) {
        await unarchiveOperator(operator.id);
      } else {
        await archiveOperator(operator.id);
      }
      await loadOperators();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible.');
    }
  };

  return (
    <section className={pageStyles.page}>
      <PageHeader
        icon={Users}
        title="Opérateurs"
        subtitle="Les personnes qui enregistrent les cycles de stérilisation."
      />

      <Card>
        <div className={listStyles.toolbar}>
          <div className={listStyles.search}>
            <Input
              label="Rechercher"
              placeholder="Nom de l’opérateur…"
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
            Nouvel opérateur
          </Button>
        </div>

        {error ? <p className={listStyles.error}>{error}</p> : null}

        {loading ? (
          <p className={listStyles.empty}>Chargement…</p>
        ) : visibleOperators.length === 0 ? (
          <p className={listStyles.empty}>
            {search.trim()
              ? 'Aucun opérateur ne correspond à la recherche.'
              : 'Aucun opérateur enregistré.'}
          </p>
        ) : (
          <div className={listStyles.tableWrap}>
            <table className={listStyles.table}>
              <thead>
                <tr>
                  <SortableHeader
                    label="Nom"
                    sortKey="name"
                    activeSortKey="name"
                    direction={sortDirection}
                    onSort={handleSort}
                  />
                  <th className={listStyles.th}>État</th>
                  <th className={listStyles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleOperators.map((operator) => (
                  <tr
                    key={operator.id}
                    className={operator.archived ? listStyles.rowArchived : undefined}
                  >
                    <td
                      className={`${listStyles.td} ${listStyles.nameCell}`}
                      data-label="Nom"
                    >
                      {operator.name}
                    </td>
                    <td className={listStyles.td} data-label="État">
                      {operator.archived ? (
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
                          onClick={() => openEditModal(operator)}
                        >
                          Renommer
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void handleArchiveToggle(operator)}
                        >
                          {operator.archived ? 'Réactiver' : 'Archiver'}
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
          title={editingOperator ? 'Renommer l’opérateur' : 'Nouvel opérateur'}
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
          <Input
            label="Nom"
            value={form.name}
            onChange={(e) => setForm({ name: e.target.value })}
            placeholder="Ex. Dr Martin"
            hint={
              editingOperator
                ? 'Apparaîtra modifié pour les cycles futurs ET passés.'
                : undefined
            }
            autoFocus
          />
          {formError ? <p className={listStyles.error}>{formError}</p> : null}
        </Modal>
      ) : null}
    </section>
  );
}
