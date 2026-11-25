/**
 * Page liste — Dossiers de traçabilité patient (PRD §6.7).
 *
 * Historique des dossiers générés : recherche, re-téléchargement PDF, suppression.
 */

import { useCallback, useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { TraceabilityDossierListItem } from '@sterio/shared';

import {
  deleteTraceabilityDossier,
  downloadTraceabilityDossierPdf,
  fetchTraceabilityDossiers,
} from '../../api/traceability-dossiers';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import listStyles from '../../components/EntityList.module.css';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { PageHeader } from '../../components/PageHeader';
import { formatDateFr } from '../../utils/display';
import pageStyles from '../page.module.css';
import styles from './DossiersTracabilite.module.css';

const PAGE_SIZE = 20;

/** État de navigation après création réussie. */
interface LocationState {
  createdCode?: string;
}

/**
 * Liste paginée des dossiers + actions PDF / supprimer.
 */
export function DossiersTracabilitePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const createdCode = (location.state as LocationState | null)?.createdCode;

  const [items, setItems] = useState<TraceabilityDossierListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(
    createdCode
      ? `Dossier ${createdCode} créé. Le PDF a été téléchargé.`
      : null,
  );
  const [toDelete, setToDelete] = useState<TraceabilityDossierListItem | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTraceabilityDossiers({
        q: appliedSearch || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les dossiers.',
      );
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // Nettoie l’état de navigation pour éviter de réafficher le succès au retour.
  useEffect(() => {
    if (createdCode) {
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [createdCode, location.pathname, navigate]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleDownload = async (item: TraceabilityDossierListItem) => {
    setError(null);
    try {
      await downloadTraceabilityDossierPdf(item.id, item.dossierCode);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Téléchargement impossible.',
      );
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteTraceabilityDossier(toDelete.id);
      setToDelete(null);
      setSuccess(`Dossier ${toDelete.dossierCode} supprimé.`);
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Suppression impossible.',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={pageStyles.page}>
      <PageHeader
        icon={FolderOpen}
        title="Dossiers traçabilité"
        subtitle="Créez un dossier PDF patient à partir d’exemplaires déjà stérilisés, et retrouvez-le ici."
      />

      {success ? <p className={styles.success}>{success}</p> : null}
      {error ? <p className={styles.error}>{error}</p> : null}

      <Card>
        <div className={listStyles.toolbar}>
          <div className={listStyles.search}>
            <Input
              label="Rechercher"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Code, nom ou prénom…"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setPage(1);
                  setAppliedSearch(search.trim());
                }
              }}
            />
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              setPage(1);
              setAppliedSearch(search.trim());
            }}
          >
            Filtrer
          </Button>
          <Button onClick={() => navigate('/dossiers-tracabilite/nouveau')}>
            Nouveau dossier
          </Button>
        </div>

        {loading ? (
          <p className={pageStyles.placeholder}>Chargement…</p>
        ) : items.length === 0 ? (
          <p className={pageStyles.placeholder}>
            {appliedSearch
              ? 'Aucun dossier ne correspond à cette recherche.'
              : 'Aucun dossier pour l’instant. Créez-en un via « Nouveau dossier ».'}
          </p>
        ) : (
          <>
            <div className={listStyles.tableWrap}>
              <table className={listStyles.table}>
                <thead>
                  <tr>
                    <th className={listStyles.th}>Code</th>
                    <th className={listStyles.th}>Patient</th>
                    <th className={listStyles.th}>Naissance</th>
                    <th className={listStyles.th}>Émission</th>
                    <th className={listStyles.th}>Dispositifs</th>
                    <th className={listStyles.th}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td className={listStyles.td}>
                        <strong>{item.dossierCode}</strong>
                      </td>
                      <td className={listStyles.td}>
                        {item.patientFirstName} {item.patientLastName}
                      </td>
                      <td className={listStyles.td}>
                        {formatDateFr(item.patientBirthDate)}
                      </td>
                      <td className={listStyles.td}>
                        {formatDateFr(item.createdAt)}
                      </td>
                      <td className={listStyles.td}>{item.itemCount}</td>
                      <td className={listStyles.td}>
                        <div className={styles.actions}>
                          <Button
                            variant="secondary"
                            onClick={() => void handleDownload(item)}
                          >
                            PDF
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => setToDelete(item)}
                          >
                            Supprimer
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.pagination}>
              <span className={styles.paginationInfo}>
                Page {page} / {totalPages} — {total} dossier
                {total > 1 ? 's' : ''}
              </span>
              <div className={styles.actions}>
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Précédent
                </Button>
                <Button
                  variant="secondary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Suivant
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {toDelete ? (
        <Modal
          title="Supprimer le dossier"
          onClose={() => setToDelete(null)}
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setToDelete(null)}
                disabled={deleting}
              >
                Annuler
              </Button>
              <Button onClick={() => void confirmDelete()} disabled={deleting}>
                {deleting ? 'Suppression…' : 'Supprimer'}
              </Button>
            </>
          }
        >
          <p>
            Supprimer définitivement le dossier{' '}
            <strong>{toDelete.dossierCode}</strong> (
            {toDelete.patientFirstName} {toDelete.patientLastName}) ? Cette
            action est irréversible.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
