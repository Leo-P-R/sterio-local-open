/**
 * En-tête de colonne triable — accessible clavier et lecteurs d’écran.
 *
 * Remplace un `<th onClick>` par un bouton explicite avec `aria-sort`.
 */

import type { SortDirection } from '../utils/list';
import styles from './EntityList.module.css';

export interface SortableHeaderProps<T extends string> {
  /** Libellé visible de la colonne. */
  label: string;
  /** Clé de tri associée à cette colonne. */
  sortKey: T;
  /** Clé actuellement utilisée pour le tri. */
  activeSortKey: T;
  /** Direction du tri actif. */
  direction: SortDirection;
  /** Callback déclenché au clic ou à l’activation clavier. */
  onSort: (key: T) => void;
}

/**
 * Affiche un en-tête de tableau triable sous forme de bouton focusable.
 */
export function SortableHeader<T extends string>({
  label,
  sortKey,
  activeSortKey,
  direction,
  onSort,
}: SortableHeaderProps<T>) {
  const isActive = activeSortKey === sortKey;
  const ariaSort = isActive
    ? direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';

  return (
    <th className={styles.th} aria-sort={ariaSort}>
      <button
        type="button"
        className={styles.sortButton}
        onClick={() => onSort(sortKey)}
      >
        {label}
        {isActive ? (
          <span className={styles.sortIndicator} aria-hidden="true">
            {direction === 'asc' ? '↑' : '↓'}
          </span>
        ) : null}
      </button>
    </th>
  );
}
