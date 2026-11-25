/**
 * Page Dispositifs — catalogue paramétrable (PRD §6.2).
 *
 * Liste recherchable avec ordre personnalisé par drag-and-drop (actifs uniquement).
 * L’ordre est persisté dans les préférences UI et réutilisé wizard / édition de cycle.
 * Les archivés sont toujours regroupés en fin de liste (non déplaçables).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Package } from 'lucide-react';
import {
  applyDeviceOrder,
  mergeDeviceOrderAfterReorder,
  type Device,
} from '@sterio/shared';

import {
  archiveDevice,
  createDevice,
  fetchDevices,
  unarchiveDevice,
  updateDevice,
} from '../../api/devices';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { PageHeader } from '../../components/PageHeader';
import listStyles from '../../components/EntityList.module.css';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import { useShowArchived } from '../../hooks/useShowArchived';
import { useUiPreferences } from '../../hooks/useUiPreferences';
import { filterBySearch } from '../../utils/list';
import { parseStrictInteger } from '../../utils/validation';
import { displayCategory } from '../../utils/display';
import pageStyles from '../page.module.css';
import { DluHelpModal } from './DluHelpModal';
import styles from './DispositifsPage.module.css';

interface DeviceFormState {
  name: string;
  category: string;
  dluDays: string;
}

const EMPTY_FORM: DeviceFormState = {
  name: '',
  category: '',
  dluDays: '90',
};

/**
 * Extrait les catégories distinctes pour alimenter la datalist de suggestion.
 */
function extractCategories(devices: Device[]): string[] {
  const set = new Set<string>();
  for (const device of devices) {
    if (device.category.trim()) {
      set.add(device.category.trim());
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
}

interface DeviceRowProps {
  device: Device;
  /** Poignée de drag active uniquement pour les lignes actives non filtrées. */
  dragEnabled: boolean;
  onEdit: (device: Device) => void;
  onArchiveToggle: (device: Device) => void;
}

/**
 * Ligne de catalogue — sortable via @dnd-kit quand `dragEnabled`.
 * La poignée est le seul élément qui déclenche le drag (souris / tactile).
 */
function DeviceRow({
  device,
  dragEnabled,
  onEdit,
  onArchiveToggle,
}: DeviceRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: device.id,
    disabled: !dragEnabled,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <tr
      ref={setNodeRef}
      style={style}
      className={[
        device.archived ? listStyles.rowArchived : undefined,
        isDragging ? styles.rowDragging : undefined,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <td className={`${listStyles.td} ${styles.dragCell}`} data-label="">
        {dragEnabled ? (
          <button
            type="button"
            className={styles.dragHandle}
            aria-label={`Réorganiser ${device.name}`}
            title="Glisser pour réorganiser"
            {...attributes}
            {...listeners}
          >
            <GripVertical size={18} aria-hidden />
          </button>
        ) : (
          <span className={styles.dragHandleDisabled} aria-hidden>
            <GripVertical size={18} />
          </span>
        )}
      </td>
      <td className={`${listStyles.td} ${listStyles.nameCell}`} data-label="Nom">
        {device.name}
      </td>
      <td className={listStyles.td} data-label="Catégorie">
        {displayCategory(device.category)}
      </td>
      <td className={listStyles.td} data-label="DLU (jours)">
        {device.dluDays}
      </td>
      <td className={listStyles.td} data-label="État">
        {device.archived ? (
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
            onClick={() => onEdit(device)}
          >
            Modifier
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onArchiveToggle(device)}
          >
            {device.archived ? 'Réactiver' : 'Archiver'}
          </Button>
        </div>
      </td>
    </tr>
  );
}

export function DispositifsPage() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useShowArchived('devices');
  const { preferences, patchPreferences } = useUiPreferences();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [form, setForm] = useState<DeviceFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Popup d’aide ADF (mode de calcul + barème DLU). */
  const [dluHelpOpen, setDluHelpOpen] = useState(false);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDevices();
      setDevices(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Impossible de charger les dispositifs.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const categories = useMemo(() => extractCategories(devices), [devices]);

  /**
   * Catalogue filtré / ordonné : ordre custom → recherche.
   * Archivés toujours en fin (via `applyDeviceOrder`).
   */
  const visibleDevices = useMemo(() => {
    const base = showArchived ? devices : devices.filter((d) => !d.archived);
    const ordered = applyDeviceOrder(base, preferences.deviceOrderIds);
    return filterBySearch(ordered, search, (d) =>
      `${d.name} ${d.category} ${d.dluDays}`,
    );
  }, [devices, showArchived, search, preferences.deviceOrderIds]);

  /** DnD uniquement sans filtre de recherche (évite un ordre partiel ambigu). */
  const dragEnabled = search.trim() === '';

  const sortableActiveIds = useMemo(
    () =>
      dragEnabled
        ? visibleDevices.filter((d) => !d.archived).map((d) => d.id)
        : [],
    [visibleDevices, dragEnabled],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      // Évite de démarrer un drag au simple clic sur la poignée.
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      // Délai court pour cohabiter avec le scroll mobile.
      activationConstraint: { delay: 180, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const openCreateModal = () => {
    setEditingDevice(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (device: Device) => {
    setEditingDevice(device);
    setForm({
      name: device.name,
      category: device.category,
      dluDays: String(device.dluDays),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (!saving) {
      setDluHelpOpen(false);
      setModalOpen(false);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const oldIndex = sortableActiveIds.indexOf(Number(active.id));
    const newIndex = sortableActiveIds.indexOf(Number(over.id));
    if (oldIndex < 0 || newIndex < 0) {
      return;
    }

    const reorderedActiveIds = arrayMove(sortableActiveIds, oldIndex, newIndex);
    const nextOrder = mergeDeviceOrderAfterReorder(
      preferences.deviceOrderIds,
      reorderedActiveIds,
    );
    patchPreferences({ deviceOrderIds: nextOrder });
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!form.name.trim()) {
      setFormError('Le nom est requis.');
      return;
    }

    const parsedDlu = parseStrictInteger(form.dluDays);
    if (!parsedDlu.ok) {
      setFormError('La DLU doit être un entier strictement positif (en jours).');
      return;
    }
    if (parsedDlu.value <= 0) {
      setFormError('La DLU doit être un entier strictement positif (en jours).');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        // Catégorie facultative — chaîne vide si non renseignée.
        category: form.category.trim(),
        dluDays: parsedDlu.value,
      };
      if (editingDevice) {
        await updateDevice(editingDevice.id, payload);
      } else {
        await createDevice(payload);
      }
      setDluHelpOpen(false);
      setModalOpen(false);
      await loadDevices();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async (device: Device) => {
    setError(null);
    try {
      if (device.archived) {
        await unarchiveDevice(device.id);
      } else {
        await archiveDevice(device.id);
      }
      await loadDevices();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible.');
    }
  };

  const tableBody = (
    <tbody>
      {visibleDevices.map((device) => (
        <DeviceRow
          key={device.id}
          device={device}
          dragEnabled={dragEnabled && !device.archived}
          onEdit={openEditModal}
          onArchiveToggle={(d) => void handleArchiveToggle(d)}
        />
      ))}
    </tbody>
  );

  return (
    <section className={pageStyles.page}>
      <PageHeader
        icon={Package}
        title="Dispositifs"
        subtitle="Gérez le catalogue des dispositifs médicaux du cabinet."
      />

      <Card>
        <div className={listStyles.toolbar}>
          <div className={listStyles.search}>
            <Input
              label="Rechercher"
              placeholder="Nom, catégorie, DLU…"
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
            Nouveau dispositif
          </Button>
        </div>

        <p className={styles.orderHint}>
          {dragEnabled
            ? "Glissez-déposez pour choisir l'ordre des dispositifs dans le module d'édition de cycle-étiquettes"
            : 'Effacez la recherche pour pouvoir réordonner les dispositifs.'}
        </p>

        {error ? <p className={listStyles.error}>{error}</p> : null}

        {loading ? (
          <p className={listStyles.empty}>Chargement…</p>
        ) : visibleDevices.length === 0 ? (
          <p className={listStyles.empty}>
            {search.trim()
              ? 'Aucun dispositif ne correspond à la recherche.'
              : 'Aucun dispositif enregistré. Créez le premier via le bouton ci-dessus.'}
          </p>
        ) : (
          <div className={listStyles.tableWrap}>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <table className={listStyles.table}>
                <thead>
                  <tr>
                    <th className={`${listStyles.th} ${styles.dragTh}`} aria-label="Ordre" />
                    <th className={listStyles.th}>Nom</th>
                    <th className={listStyles.th}>Catégorie</th>
                    <th className={listStyles.th}>DLU (jours)</th>
                    <th className={listStyles.th}>État</th>
                    <th className={listStyles.th}>Actions</th>
                  </tr>
                </thead>
                <SortableContext
                  items={sortableActiveIds}
                  strategy={verticalListSortingStrategy}
                >
                  {tableBody}
                </SortableContext>
              </table>
            </DndContext>
          </div>
        )}
      </Card>

      {modalOpen ? (
        <Modal
          title={editingDevice ? 'Modifier le dispositif' : 'Nouveau dispositif'}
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
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Ex. Turbine"
            hint={
              editingDevice
                ? 'Apparaîtra modifié pour les cycles futurs ET passés.'
                : undefined
            }
            autoFocus
          />
          <div className={styles.categoryField}>
            <label className={styles.categoryLabel} htmlFor="device-category">
              Catégorie
            </label>
            <input
              id="device-category"
              className={styles.categoryInput}
              list="device-category-suggestions"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              placeholder="Ex. Rotatif"
            />
            <datalist id="device-category-suggestions">
              {categories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
            <span className={styles.categoryHint}>
              Facultatif — saisie libre ; les catégories déjà utilisées sont proposées.
            </span>
          </div>
          <div className={styles.dluField}>
            <Input
              label="DLU (jours)"
              type="number"
              min={1}
              step={1}
              value={form.dluDays}
              onChange={(e) => setForm((f) => ({ ...f, dluDays: e.target.value }))}
            />
            <button
              type="button"
              className={styles.dluHelpLink}
              onClick={() => setDluHelpOpen(true)}
            >
              Comment calculer la DLU (Date Limite d'Utilisation) ?
            </button>
          </div>
          {formError ? <p className={listStyles.error}>{formError}</p> : null}
        </Modal>
      ) : null}

      {dluHelpOpen ? <DluHelpModal onClose={() => setDluHelpOpen(false)} /> : null}
    </section>
  );
}
