/**
 * Icône d’information qui ouvre le texte dans la fenêtre modale de l’application.
 *
 * La note ne s’incruste pas dans la tuile : elle utilise la même modale que les
 * autres confirmations, refermable par la croix. Rien n’est mémorisé.
 */

import { Info } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Modal } from './Modal';
import styles from './InfoHint.module.css';

export interface InfoHintProps {
  /** Nom accessible du bouton, repris comme titre de la fenêtre. */
  label: string;
  /** Texte affiché dans la fenêtre. */
  children: ReactNode;
}

/**
 * Affiche une icône qui révèle son texte dans une modale.
 */
export function InfoHint({ label, children }: InfoHintProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.button}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={label}
        onClick={() => setOpen(true)}
      >
        <Info aria-hidden="true" size={18} strokeWidth={2.25} />
      </button>
      {open ? (
        <Modal title={label} onClose={() => setOpen(false)}>
          <p className={styles.text}>{children}</p>
        </Modal>
      ) : null}
    </div>
  );
}
