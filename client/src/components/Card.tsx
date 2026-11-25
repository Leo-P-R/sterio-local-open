/**
 * Carte neumorphique — conteneur de surface pour regrouper un contenu interactif
 * ou informatif (relief extrudé).
 */

import type { HTMLAttributes, ReactNode } from 'react';
import styles from './Card.module.css';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  /** Titre optionnel affiché en tête de carte. */
  title?: string;
  /** Actions alignées à droite du titre (ex. Enregistrer / Annuler). */
  actions?: ReactNode;
}

/**
 * Affiche une carte avec ombre neumorphique « raised ».
 */
export function Card({ children, title, actions, className, ...rest }: CardProps) {
  const classes = [styles.card, className].filter(Boolean).join(' ');

  return (
    <div className={classes} {...rest}>
      {title || actions ? (
        <div className={styles.header}>
          {title ? <h2 className={styles.title}>{title}</h2> : <span />}
          {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
