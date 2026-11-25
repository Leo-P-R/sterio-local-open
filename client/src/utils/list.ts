/**
 * Utilitaires de tri et recherche côté client pour les listes de paramétrage.
 */

/** Direction de tri ascendante ou descendante. */
export type SortDirection = 'asc' | 'desc';

/**
 * Filtre une liste selon une chaîne de recherche (insensible à la casse).
 */
export function filterBySearch<T>(
  items: T[],
  search: string,
  getSearchableText: (item: T) => string,
): T[] {
  const query = search.trim().toLowerCase();
  if (!query) {
    return items;
  }
  return items.filter((item) =>
    getSearchableText(item).toLowerCase().includes(query),
  );
}

/**
 * Trie une copie de la liste selon une clé extraite de chaque élément.
 */
export function sortItems<T>(
  items: T[],
  getValue: (item: T) => string | number,
  direction: SortDirection,
): T[] {
  return [...items].sort((a, b) => {
    const valueA = getValue(a);
    const valueB = getValue(b);
    const comparison =
      valueA < valueB ? -1 : valueA > valueB ? 1 : 0;
    return direction === 'asc' ? comparison : -comparison;
  });
}

/**
 * Inverse la direction de tri (utilisé au clic sur un en-tête de colonne).
 */
export function toggleSortDirection(current: SortDirection): SortDirection {
  return current === 'asc' ? 'desc' : 'asc';
}
