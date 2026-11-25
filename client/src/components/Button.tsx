/**
 * Bouton neumorphique — actions primaires et secondaires de l’interface.
 */

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  /** Variante visuelle (primaire = accent émeraude). */
  variant?: ButtonVariant;
}

/**
 * Bouton accessible avec états hover / active / disabled.
 * `forwardRef` permet de restituer le focus (ex. fermeture du menu mobile).
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { children, variant = 'primary', className, type = 'button', ...rest },
    ref,
  ) {
    const classes = [styles.button, styles[variant], className]
      .filter(Boolean)
      .join(' ');

    return (
      <button ref={ref} type={type} className={classes} {...rest}>
        {children}
      </button>
    );
  },
);
