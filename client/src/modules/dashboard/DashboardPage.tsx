/**
 * Tableau de bord — historique, statistiques et accès aux cycles.
 *
 * Cartes du mois en cours, liste paginée filtrable.
 */

import { useCallback, useEffect, useState } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  formatCalendarMonthFr,
  type BackupAlert,
  type BackupRestoreOffer,
  type CycleListFilters,
  type CycleListItem,
  type CycleStatus,
  type CurrentMonthStats,
  type Operator,
  type Sterilizer,
} from '@sterio/shared';

import {
  dismissRestoreOffer,
  fetchBackupStatus,
  restoreLatestBackup,
} from '../../api/backup';
import {
  downloadCycleReportPdf,
  fetchCycles,
  fetchCurrentMonthStats,
} from '../../api/cycles';
import { openForPrint } from '../../api/print';
import { fetchOperators } from '../../api/operators';
import { fetchSterilizers } from '../../api/sterilizers';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Modal } from '../../components/Modal';
import listStyles from '../../components/EntityList.module.css';
import { Input } from '../../components/Input';
import { PageHeader } from '../../components/PageHeader';
import { cycleStatusLabel, formatDateFr } from '../../utils/display';
import pageStyles from '../page.module.css';
import styles from './DashboardPage.module.css';

/** Filtres locaux du formulaire (chaînes pour les champs contrôlés). */
interface FilterForm {
  dateFrom: string;
  dateTo: string;
  sterilizerId: string;
  operatorId: string;
  status: string;
  cycleNumber: string;
  device: string;
}

const EMPTY_FILTERS: FilterForm = {
  dateFrom: '',
  dateTo: '',
  sterilizerId: '',
  operatorId: '',
  status: '',
  cycleNumber: '',
  device: '',
};

const PAGE_SIZE = 20;

/** Classe CSS du badge de statut. */
function statusClass(status: CycleStatus): string {
  switch (status) {
    case 'conforme':
      return styles.statusConforme;
    case 'non_conforme':
      return styles.statusNonConforme;
    case 'test':
      return styles.statusTest;
  }
}

/** Convertit le formulaire local en filtres API. */
function toApiFilters(form: FilterForm, page: number): CycleListFilters {
  return {
    dateFrom: form.dateFrom || undefined,
    dateTo: form.dateTo || undefined,
    sterilizerId: form.sterilizerId ? Number(form.sterilizerId) : undefined,
    operatorId: form.operatorId ? Number(form.operatorId) : undefined,
    status: (form.status || undefined) as CycleStatus | undefined,
    cycleNumber: form.cycleNumber ? Number(form.cycleNumber) : undefined,
    device: form.device.trim() || undefined,
    page,
    pageSize: PAGE_SIZE,
  };
}

/**
 * Titres des deux cartes.
 * Le mois est nommé seulement quand les chiffres sont là et que `YYYY-MM` est lisible.
 * Pendant le chargement, en cas d’erreur, ou si le mois est illisible, le titre reste générique.
 */
function statCardTitles(
  loading: boolean,
  error: string | null,
  month: string | undefined,
): { devices: string; cycles: string } {
  const monthName = month === undefined ? null : formatCalendarMonthFr(month);
  if (loading || error !== null || monthName === null) {
    return {
      devices: 'Dispositifs stérilisés ce mois-ci',
      cycles: 'Cycles ce mois-ci',
    };
  }
  return {
    devices: `Dispositifs stérilisés en ${monthName}`,
    cycles: `Cycles en ${monthName}`,
  };
}

/**
 * Page d’accueil : stats du mois, filtres, liste des cycles.
 */
export function DashboardPage() {
  const [stats, setStats] = useState<CurrentMonthStats | null>(null);
  const [items, setItems] = useState<CycleListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<FilterForm>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<FilterForm>(EMPTY_FILTERS);
  const [sterilizers, setSterilizers] = useState<Sterilizer[]>([]);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Échec d’impression d’un rapport, distinct du chargement de la liste. */
  const [reportError, setReportError] = useState<string | null>(null);
  const [backupAlert, setBackupAlert] = useState<BackupAlert | null>(null);
  const [restoreOffer, setRestoreOffer] = useState<BackupRestoreOffer | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [printingReportId, setPrintingReportId] = useState<number | null>(null);

  const loadCatalog = useCallback(async () => {
    const [sters, ops] = await Promise.all([
      fetchSterilizers(),
      fetchOperators(),
    ]);
    setSterilizers(sters);
    setOperators(ops);
  }, []);

  const loadData = useCallback(async (filters: FilterForm, pageNum: number) => {
    setLoading(true);
    setError(null);
    setReportError(null);
    try {
      const [monthStats, list] = await Promise.all([
        fetchCurrentMonthStats(),
        fetchCycles(toApiFilters(filters, pageNum)),
      ]);
      setStats(monthStats);
      setItems(list.items);
      setTotal(list.total);
      setPage(list.page);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossible de charger le tableau de bord.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog().catch(() => {
      // Les listes de filtres restent vides si le catalogue échoue.
    });
    void loadData(EMPTY_FILTERS, 1);
  }, [loadCatalog, loadData]);

  useEffect(() => {
    let cancelled = false;
    void fetchBackupStatus()
      .then((status) => {
        if (cancelled) {
          return;
        }
        setBackupAlert(status.alert);
        setRestoreOffer(status.restoreOffer);
      })
      .catch(() => {
        // Le tableau de bord reste utilisable si les sauvegardes ne répondent pas.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleApplyFilters = () => {
    setApplied(form);
    void loadData(form, 1);
  };

  const handleResetFilters = () => {
    setForm(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    void loadData(EMPTY_FILTERS, 1);
  };

  const handleRestoreLater = async () => {
    setRestoreError(null);
    try {
      await dismissRestoreOffer();
      setRestoreOffer(null);
    } catch (err) {
      setRestoreError(
        err instanceof Error ? err.message : 'Impossible de masquer la proposition.',
      );
    }
  };

  const handleRestoreLatest = async () => {
    setRestoring(true);
    setRestoreError(null);
    try {
      await restoreLatestBackup();
      window.location.reload();
    } catch (err) {
      setRestoring(false);
      setRestoreError(
        err instanceof Error ? err.message : 'La restauration a échoué.',
      );
    }
  };

  /**
   * Ouvre le rapport du cycle dans le lecteur.
   * Sans pont, retombe sur l’enregistrement du PDF.
   */
  const handlePrintReport = async (cycle: CycleListItem) => {
    setReportError(null);
    setPrintingReportId(cycle.id);
    let recording = false;
    try {
      const outcome = await openForPrint('report', cycle.id);
      if (outcome === 'save') {
        recording = true;
        await downloadCycleReportPdf(cycle.id, cycle.cycleNumber);
      }
    } catch (err) {
      const fallback = recording
        ? 'Enregistrement impossible.'
        : 'Impression impossible.';
      setReportError(
        err instanceof Error && err.message.trim() !== ''
          ? err.message
          : fallback,
      );
    } finally {
      setPrintingReportId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const statTitles = statCardTitles(loading, error, stats?.month);

  return (
    <section className={pageStyles.page}>
      <PageHeader
        icon={LayoutDashboard}
        title="Tableau de bord"
        subtitle="Retrouvez l’historique de vos cycles et un aperçu du mois en cours."
      />

      {backupAlert ? (
        <p className={styles.backupAlert} role="alert">
          {backupAlert.message}{' '}
          <Link className={styles.backupAlertLink} to="/parametres#sauvegardes">
            Voir les sauvegardes
          </Link>
        </p>
      ) : null}

      <div className={styles.statsGrid}>
        <Card title={statTitles.devices}>
          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {stats ? stats.devicesSterilized : '—'}
            </span>
            <span className={styles.statLabel}>
              Uniquement les cycles conformes
            </span>
          </div>
        </Card>
        <Card title={statTitles.cycles}>
          <div className={styles.statCard}>
            <span className={styles.statValue}>{stats ? stats.cyclesCount : '—'}</span>
            <span className={styles.statLabel}>Tous les cycles enregistrés</span>
          </div>
        </Card>
      </div>

      <Card title="Cycles enregistrés">
        {error ? <p className={styles.error}>{error}</p> : null}
        {reportError ? (
          <p className={styles.error} role="alert">
            {reportError}
          </p>
        ) : null}
        {loading ? (
          <p className={pageStyles.placeholder}>Chargement des cycles…</p>
        ) : items.length === 0 ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>Aucun cycle trouvé</p>
            <p>
              {Object.values(applied).some((v) => v)
                ? 'Aucun cycle ne correspond aux filtres sélectionnés. Essayez d’élargir la recherche.'
                : 'Aucun cycle n’a encore été enregistré. Commencez par créer un cycle depuis Étiquettes.'}
            </p>
            <div className={styles.filterActions}>
              <Link to="/etiquettes">
                <Button>Nouveau cycle</Button>
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className={listStyles.tableWrap}>
              <table className={listStyles.table}>
                <thead>
                  <tr>
                    <th className={listStyles.th}>Date</th>
                    <th className={listStyles.th}>Stérilisateur</th>
                    <th className={listStyles.th}>N°</th>
                    <th className={listStyles.th}>Opérateur</th>
                    <th className={listStyles.th}>Dispositifs</th>
                    <th className={listStyles.th}>Statut</th>
                    <th className={listStyles.th}>Pièces jointes</th>
                    <th className={listStyles.th}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((cycle) => (
                    <tr key={cycle.id}>
                      <td className={listStyles.td} data-label="Date">
                        {formatDateFr(cycle.cycleDate)}
                      </td>
                      <td className={listStyles.td} data-label="Stérilisateur">
                        {cycle.sterilizerName}
                      </td>
                      <td className={listStyles.td} data-label="N°">
                        <Link className={styles.cycleLink} to={`/cycles/${cycle.id}`}>
                          {cycle.cycleNumber}
                        </Link>
                      </td>
                      <td className={listStyles.td} data-label="Opérateur">
                        {cycle.operatorName}
                      </td>
                      <td className={listStyles.td} data-label="Dispositifs">
                        {cycle.deviceCount}
                      </td>
                      <td className={listStyles.td} data-label="Statut">
                        <span
                          className={`${styles.statusBadge} ${statusClass(cycle.status)}`}
                        >
                          {cycleStatusLabel(cycle.status)}
                        </span>
                      </td>
                      <td className={listStyles.td} data-label="Pièces jointes">
                        {cycle.hasAttachments ? (
                          <span
                            className={styles.attachIndicator}
                            title="Pièces jointes présentes"
                            aria-label="Pièces jointes présentes"
                          >
                            ✓
                          </span>
                        ) : (
                          <span className={styles.attachEmpty}>—</span>
                        )}
                      </td>
                      <td className={listStyles.td} data-label="Actions">
                        <div className={styles.rowActions}>
                          <Link
                            className={styles.linkButton}
                            to={`/cycles/${cycle.id}`}
                          >
                            Détail
                          </Link>
                          <Link
                            className={styles.linkButton}
                            to={`/cycles/${cycle.id}#attachments`}
                          >
                            Photos
                          </Link>
                          <button
                            type="button"
                            className={styles.linkButton}
                            disabled={printingReportId !== null}
                            onClick={() => void handlePrintReport(cycle)}
                          >
                            {printingReportId === cycle.id
                              ? 'Préparation…'
                              : 'Rapport PDF'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.pagination}>
              <span className={styles.paginationInfo}>
                {total} cycle{total !== 1 ? 's' : ''} — page {page} / {totalPages}
              </span>
              <div className={styles.paginationButtons}>
                <Button
                  variant="secondary"
                  disabled={page <= 1 || loading}
                  onClick={() => void loadData(applied, page - 1)}
                >
                  Précédent
                </Button>
                <Button
                  variant="secondary"
                  disabled={page >= totalPages || loading}
                  onClick={() => void loadData(applied, page + 1)}
                >
                  Suivant
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
      <Card title="Recherche et filtres">
        <div className={styles.filters}>
          <Input
            label="Date de début"
            type="date"
            value={form.dateFrom}
            onChange={(e) => setForm((f) => ({ ...f, dateFrom: e.target.value }))}
          />
          <Input
            label="Date de fin"
            type="date"
            value={form.dateTo}
            onChange={(e) => setForm((f) => ({ ...f, dateTo: e.target.value }))}
          />
          <div className={styles.selectField}>
            <label className={styles.selectLabel} htmlFor="filter-sterilizer">
              Stérilisateur
            </label>
            <select
              id="filter-sterilizer"
              className={styles.select}
              value={form.sterilizerId}
              onChange={(e) =>
                setForm((f) => ({ ...f, sterilizerId: e.target.value }))
              }
            >
              <option value="">Tous</option>
              {sterilizers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.archived ? ' (archivé)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.selectField}>
            <label className={styles.selectLabel} htmlFor="filter-operator">
              Opérateur
            </label>
            <select
              id="filter-operator"
              className={styles.select}
              value={form.operatorId}
              onChange={(e) =>
                setForm((f) => ({ ...f, operatorId: e.target.value }))
              }
            >
              <option value="">Tous</option>
              {operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {o.archived ? ' (archivé)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.selectField}>
            <label className={styles.selectLabel} htmlFor="filter-status">
              Statut
            </label>
            <select
              id="filter-status"
              className={styles.select}
              value={form.status}
              onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
            >
              <option value="">Tous</option>
              <option value="conforme">Conforme</option>
              <option value="non_conforme">Non conforme</option>
              <option value="test">Test</option>
            </select>
          </div>
          <Input
            label="N° de cycle"
            type="number"
            min={1}
            inputMode="numeric"
            value={form.cycleNumber}
            onChange={(e) => setForm((f) => ({ ...f, cycleNumber: e.target.value }))}
          />
          <Input
            label="Dispositif contenu"
            type="search"
            placeholder="Nom du dispositif…"
            value={form.device}
            onChange={(e) => setForm((f) => ({ ...f, device: e.target.value }))}
          />
        </div>
        <div className={styles.filterActions}>
          <Button onClick={handleApplyFilters}>Appliquer</Button>
          <Button variant="secondary" onClick={handleResetFilters}>
            Réinitialiser
          </Button>
        </div>
      </Card>

      {restoreOffer ? (
        <Modal
          title="Restaurer la dernière sauvegarde ?"
          onClose={() => {
            if (!restoring) {
              void handleRestoreLater();
            }
          }}
          footer={
            <>
              <Button
                variant="secondary"
                disabled={restoring}
                onClick={() => void handleRestoreLater()}
              >
                Plus tard
              </Button>
              <Button disabled={restoring} onClick={() => void handleRestoreLatest()}>
                {restoring ? 'Restauration…' : 'Restaurer'}
              </Button>
            </>
          }
        >
          <p>
            La sauvegarde du {restoreOffer.label} peut remplir ce cabinet, encore
            vide. Restaurer remplace l’état actuel par le contenu de cette archive.
          </p>
          {restoreError ? (
            <p className={styles.error} role="alert">
              {restoreError}
            </p>
          ) : null}
        </Modal>
      ) : null}
    </section>
  );
}
