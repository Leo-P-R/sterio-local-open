/**
 * Fondu léger au changement de route — transition de page sans lib externe.
 */

import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import styles from './PageTransition.module.css';

export interface PageTransitionProps {
  children: ReactNode;
}

/**
 * Remonte le contenu à chaque changement de chemin avec un fondu court.
 */
export function PageTransition({ children }: PageTransitionProps) {
  const location = useLocation();

  return (
    <div key={location.pathname} className={styles.fade}>
      {children}
    </div>
  );
}
