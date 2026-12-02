/**
 * Navigation latérale Stério — accès aux 7 modules.
 *
 * Sur desktop : barre fixe à gauche.
 * Sous le breakpoint : tiroir repliable déclenché par un bouton hamburger.
 * Accessibilité mobile : `inert` / `aria-hidden` hors écran, Échap, retour focus.
 *
 * Ordre : usage quotidien en haut, configuration sous un séparateur.
 */

import {
  CircleHelp,
  FolderOpen,
  Gauge,
  LayoutDashboard,
  Package,
  Settings,
  Tags,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  type RefObject,
} from 'react';
import { NavLink } from 'react-router-dom';
import sterioMark from '../assets/sterio-mark.png';
import { useIsNarrowViewport } from '../hooks/useIsNarrowViewport';
import styles from './Sidebar.module.css';

/** Entrées de navigation — groupe « usage quotidien ». */
const NAV_PRIMARY: ReadonlyArray<{
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}> = [
  { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, end: true },
  { to: '/etiquettes', label: 'Étiquettes', icon: Tags },
  { to: '/dossiers-tracabilite', label: 'Dossiers traçabilité', icon: FolderOpen },
];

/** Entrées de navigation — groupe « configuration ». */
const NAV_SETTINGS: ReadonlyArray<{
  to: string;
  label: string;
  icon: LucideIcon;
}> = [
  { to: '/dispositifs', label: 'Dispositifs', icon: Package },
  { to: '/sterilisateurs', label: 'Stérilisateurs', icon: Gauge },
  { to: '/operateurs', label: 'Opérateurs', icon: Users },
  { to: '/parametres', label: 'Paramètres', icon: Settings },
];

export interface SidebarProps {
  /** Indique si le tiroir mobile est ouvert. */
  open: boolean;
  /** Ferme le tiroir (après navigation, overlay ou Échap). */
  onClose: () => void;
  /** Élément auquel restituer le focus à la fermeture (bouton Menu). */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Lien de navigation avec icône Lucide.
 */
function NavItem({
  to,
  label,
  icon: Icon,
  end,
  drawerInactive,
  onClose,
}: {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  drawerInactive: boolean;
  onClose: () => void;
}) {
  return (
    <NavLink
      to={to}
      end={end ?? false}
      tabIndex={drawerInactive ? -1 : undefined}
      className={({ isActive }) =>
        [styles.link, isActive ? styles.linkActive : '']
          .filter(Boolean)
          .join(' ')
      }
      onClick={onClose}
    >
      <Icon className={styles.linkIcon} size={18} strokeWidth={2} aria-hidden />
      <span>{label}</span>
    </NavLink>
  );
}

/**
 * Affiche la marque Stério et les liens de module.
 * Les styles actifs utilisent l’ombre inset pour l’état sélectionné.
 */
export function Sidebar({ open, onClose, returnFocusRef }: SidebarProps) {
  const isNarrow = useIsNarrowViewport();
  const asideRef = useRef<HTMLElement>(null);
  const wasOpenRef = useRef(false);

  /** Sur mobile, le tiroir fermé ne doit ni recevoir le focus ni être annoncé. */
  const drawerInactive = isNarrow && !open;

  // Fermeture clavier (Échap) tant que le tiroir mobile est ouvert.
  useEffect(() => {
    if (!open || !isNarrow) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isNarrow, onClose]);

  // Focus : à l’ouverture → premier lien ; à la fermeture → bouton Menu.
  useEffect(() => {
    if (!isNarrow) {
      wasOpenRef.current = open;
      return;
    }

    if (open && !wasOpenRef.current) {
      const firstLink = asideRef.current?.querySelector<HTMLElement>('a, button');
      firstLink?.focus();
    } else if (!open && wasOpenRef.current) {
      returnFocusRef?.current?.focus();
    }

    wasOpenRef.current = open;
  }, [open, isNarrow, returnFocusRef]);

  return (
    <>
      {/* Overlay mobile : ferme le menu au clic extérieur. */}
      <div
        className={[styles.overlay, open ? styles.overlayVisible : '']
          .filter(Boolean)
          .join(' ')}
        onClick={onClose}
        aria-hidden={!open}
      />

      <aside
        ref={asideRef}
        className={[styles.sidebar, open ? styles.sidebarOpen : '']
          .filter(Boolean)
          .join(' ')}
        aria-label="Navigation principale"
        aria-hidden={drawerInactive || undefined}
        // `inert` retire le sous-arbre du parcours clavier / pointeur (tiroir hors écran).
        {...(drawerInactive ? ({ inert: true } as { inert: boolean }) : {})}
      >
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden>
            <img
              className={styles.brandMarkIcon}
              src={sterioMark}
              alt=""
              width={34}
              height={34}
              decoding="async"
            />
          </span>
          <div>
            <p className={styles.brandName}>Stério</p>
            <p className={styles.brandTagline}>Traçabilité stérilisation</p>
          </div>
        </div>

        <nav className={styles.nav}>
          {NAV_PRIMARY.map((item) => (
            <NavItem
              key={item.to}
              {...item}
              drawerInactive={drawerInactive}
              onClose={onClose}
            />
          ))}

          <div className={styles.separator} role="separator" aria-hidden />

          {NAV_SETTINGS.map((item) => (
            <NavItem
              key={item.to}
              {...item}
              drawerInactive={drawerInactive}
              onClose={onClose}
            />
          ))}
        </nav>

        <div className={styles.helpSlot}>
          <div className={styles.separator} role="separator" aria-hidden />
          <NavItem
            to="/aide"
            label="Aide"
            icon={CircleHelp}
            drawerInactive={drawerInactive}
            onClose={onClose}
          />
        </div>
      </aside>
    </>
  );
}
