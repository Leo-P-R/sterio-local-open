/**
 * Badge d’état compact — distinction visuelle actif / archivé.
 */

import type { ReactNode } from 'react';
import styles from './Badge.module.css';

export type BadgeVariant = 'archived' | 'active';

export interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
}

/**
 * Affiche un libellé d’état discret (ex. « Archivé »).
 */
export function Badge({ children, variant = 'archived' }: BadgeProps) {
  return <span className={`${styles.badge} ${styles[variant]}`}>{children}</span>;
}
