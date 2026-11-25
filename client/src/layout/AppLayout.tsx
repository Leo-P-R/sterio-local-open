/**
 * Coquille applicative — navigation latérale + zone de contenu principale.
 */

import { useRef, useState, type ReactNode } from 'react';
import { Button } from '../components/Button';
import { PageTransition } from '../components/PageTransition';
import { Sidebar } from '../components/Sidebar';
import styles from './AppLayout.module.css';
import { UpdateBanner } from './UpdateBanner';

export interface AppLayoutProps {
  children: ReactNode;
}

/**
 * Layout responsive : sidebar fixe desktop, tiroir + bouton menu sur mobile.
 */
export function AppLayout({ children }: AppLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <div className={styles.shell}>
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        returnFocusRef={menuButtonRef}
      />

      <div className={styles.mainColumn}>
        <header className={styles.topBar}>
          <Button
            ref={menuButtonRef}
            variant="secondary"
            aria-label="Ouvrir le menu de navigation"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
          >
            Menu
          </Button>
        </header>

        <main className={styles.content}>
          <UpdateBanner />
          <PageTransition>{children}</PageTransition>
        </main>
      </div>
    </div>
  );
}
