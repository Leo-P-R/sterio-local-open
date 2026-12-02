/**
 * Question repliable de l’aide.
 *
 * `<details>` natif : le clavier ouvre et ferme, le signe à droite
 * passe de + à –. L’ancre permet d’arriver directement sur la question.
 */

import { useEffect, useRef, type ReactNode } from 'react';
import styles from './AidePage.module.css';

export interface FaqItemProps {
  id: string;
  question: string;
  children: ReactNode;
}

/**
 * Affiche une question. Si l’adresse pointe vers son ancre, elle s’ouvre.
 */
export function FaqItem({ id, question, children }: FaqItemProps) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const details = ref.current;
    if (!details) {
      return;
    }
    if (window.location.hash === `#${id}`) {
      details.open = true;
      details.scrollIntoView({ block: 'start' });
    }
  }, [id]);

  return (
    <details ref={ref} id={id} className={styles.item}>
      <summary className={styles.summary}>{question}</summary>
      <div className={styles.answer}>{children}</div>
    </details>
  );
}
