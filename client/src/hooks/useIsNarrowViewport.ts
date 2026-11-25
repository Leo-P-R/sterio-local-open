/**
 * Détection du viewport « étroit » (tiroir mobile vs sidebar fixe).
 *
 * S’aligne sur `breakpoints.sidebarCollapse` (900 px) — même seuil que le
 * layout AppLayout / Sidebar. Utile pour adapter le comportement (ex. ne pas
 * déclencher un téléchargement PDF automatique sur mobile).
 */

import { useEffect, useState } from 'react';
import { breakpoints } from '../theme/tokens';

/**
 * Suit le media query `(max-width: sidebarCollapse)`.
 *
 * @returns `true` lorsque la largeur viewport est ≤ 900 px (mode mobile / tiroir).
 */
export function useIsNarrowViewport(): boolean {
  const query = `(max-width: ${breakpoints.sidebarCollapse}px)`;
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setIsNarrow(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);

  return isNarrow;
}
