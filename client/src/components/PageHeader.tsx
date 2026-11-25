/**
 * En-tête de page unifié — icône + titre + sous-titre + zone d’actions.
 *
 * Garantit une hiérarchie visuelle cohérente sur tous les modules.
 */

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './PageHeader.module.css';

export interface PageHeaderProps {
  /** Titre principal de la page. */
  title: string;
  /** Phrase courte décrivant l’utilité de la page. */
  subtitle?: string;
  /** Icône Lucide alignée sur le titre (même glyphe que la nav si possible). */
  icon?: LucideIcon;
  /** Boutons ou liens placés à droite du titre (desktop). */
  actions?: ReactNode;
}

/**
 * Affiche l’en-tête de module avec icône optionnelle et actions.
 */
export function PageHeader({
  title,
  subtitle,
  icon: Icon,
  actions,
}: PageHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.titleRow}>
        <div className={styles.titleBlock}>
          {Icon ? (
            <span className={styles.iconWrap} aria-hidden>
              <Icon size={22} strokeWidth={2.25} />
            </span>
          ) : null}
          <div className={styles.textBlock}>
            <h1 className={styles.title}>{title}</h1>
            {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
          </div>
        </div>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
    </header>
  );
}
