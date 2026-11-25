/**
 * Fenêtre modale accessible — formulaires de création / édition.
 *
 * Piège de focus complet : Tab / Shift+Tab restent dans la modale,
 * Échap ferme, le focus est restauré à l’élément déclencheur à la fermeture.
 *
 * Le focus initial et le piège clavier ne se branchent qu’à l’ouverture :
 * onClose est lu via une ref pour éviter de re-focaliser la croix à chaque
 * re-render du parent (ex. frappe dans un champ contrôlé).
 *
 * Empilement : plusieurs modales peuvent coexister (ex. aide DLU au-dessus
 * du formulaire Dispositif). Seule la plus haute réagit à Échap ; le z-index
 * suit la profondeur pour garder l’ordre visuel correct.
 */

import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styles from './Modal.module.css';

/**
 * Profondeur d’empilement des modales ouvertes (module-level).
 * Gérée exclusivement dans l’effet de montage / démontage pour rester
 * correcte sous Strict Mode (effet → cleanup → effet).
 */
let openModalDepth = 0;

export interface ModalProps {
  /** Titre affiché en tête de la modale. */
  title: string;
  /** Contenu principal (formulaire). */
  children: ReactNode;
  /** Actions en pied de modale (boutons Enregistrer / Annuler). */
  footer?: ReactNode;
  /** Fermeture demandée par l’utilisateur (croix, Échap, clic extérieur). */
  onClose: () => void;
  /**
   * Largeur du dialogue : `default` (formulaires) ou `wide` (contenu
   * tabulaire dense, ex. guide DLU).
   */
  size?: 'default' | 'wide';
}

/**
 * Retourne les éléments focusables visibles à l’intérieur d’un conteneur.
 */
function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (element) => element.offsetParent !== null,
  );
}

/**
 * Premier champ de saisie du corps de modale, s’il existe.
 * Évite de démarrer sur le bouton fermer (premier focusable du DOM).
 */
function getInitialFocusTarget(container: HTMLElement): HTMLElement | null {
  const field = container.querySelector<HTMLElement>(
    'input:not([disabled]), textarea:not([disabled]), select:not([disabled])',
  );
  if (field && field.offsetParent !== null) {
    return field;
  }

  const focusable = getFocusableElements(container);
  return focusable[0] ?? null;
}

/**
 * Affiche une modale centrée avec confinement et restauration du focus.
 */
export function Modal({
  title,
  children,
  footer,
  onClose,
  size = 'default',
}: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  /** Toujours la dernière version de onClose, sans relancer l’effet de montage. */
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  /** Profondeur de cette instance (pour Échap et z-index). */
  const depthRef = useRef(0);
  const [depth, setDepth] = useState(0);

  useEffect(() => {
    openModalDepth += 1;
    depthRef.current = openModalDepth;
    setDepth(openModalDepth);

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const dialog = dialogRef.current;
    if (dialog) {
      const target = getInitialFocusTarget(dialog);
      if (target) {
        target.focus();
      } else {
        dialog.focus();
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      // Ignorer Échap / Tab si une modale plus récente est ouverte par-dessus.
      if (depthRef.current !== openModalDepth) {
        return;
      }

      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) {
        return;
      }

      const focusable = getFocusableElements(dialogRef.current);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !dialogRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialogRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      openModalDepth = Math.max(0, openModalDepth - 1);
      previousFocusRef.current?.focus();
    };
  }, []);

  const dialogClass =
    size === 'wide' ? `${styles.dialog} ${styles.dialogWide}` : styles.dialog;

  return (
    <div
      className={styles.overlay}
      role="presentation"
      style={{ zIndex: 100 + depth }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className={dialogClass}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            aria-label="Fermer"
          >
            <X size={16} strokeWidth={2.25} aria-hidden />
          </button>
        </header>
        <div className={styles.body}>{children}</div>
        {footer ? <footer className={styles.footer}>{footer}</footer> : null}
      </div>
    </div>
  );
}
