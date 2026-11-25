/**
 * Tokens de design Stério — source unique des couleurs, ombres et rayons.
 *
 * Palette neumorphique clair / vert émeraude (PRD §10). Les composants doivent
 * importer ces tokens (ou les variables CSS dérivées) — jamais de couleurs en dur.
 *
 * Contrastes : textes et fonds portant du texte visent ≥ 4,5:1 sur `#F9F9F6`.
 * L’accent `#10B77F` est réservé aux surfaces (boutons, focus) avec texte blanc ;
 * le texte principal utilise `#172621` (~16:1) et le muted `#5C7069` (~5,5:1).
 */

/** Palette chromatique de l’application. */
export const colors = {
  /** Fond dominant off-white chaud. */
  background: '#F9F9F6',
  /** Surface des cartes et contrôles (identique au fond — relief via ombres). */
  surface: '#F9F9F6',
  /** Accent primaire (boutons, focus, états actifs). */
  accent: '#10B77F',
  /** Accent plus soutenu (survol des boutons / liens). */
  accentStrong: '#0E9A6B',
  /** Fond secondaire / chips / zones discrètes. */
  secondary: '#E6F0EB',
  /**
   * Accent décoratif / grands caractères (stats, pastilles).
   * Alias secondary pour les usages « soft » existants.
   */
  accentSoft: '#E6F0EB',
  /** Fond muted (zones secondaires). */
  muted: '#EDF2F0',
  /** Texte principal. */
  text: '#172621',
  /** Texte secondaire / labels. */
  textMuted: '#5C7069',
  /** Texte sur fond accent (contraste élevé). */
  textOnAccent: '#FFFFFF',
  /** Bordures et séparateurs discrets. */
  border: '#DAE7E0',
  /** Fond des champs de saisie. */
  input: '#E0EBE6',
  /** État succès (cycle conforme). */
  success: '#0E9A6B',
  /** État erreur / non-conformité. */
  danger: '#DD333C',
  /** État neutre / cycle de test. */
  neutral: '#5C7069',
  /** Ombre claire neumorphique. */
  shadowLight: '#FFFFFF',
  /** Ombre sombre neumorphique. */
  shadowDark: '#BCD2C9',
  /** Overlay du tiroir mobile. */
  overlay: 'rgba(23, 38, 33, 0.28)',
} as const;

/** Ombres neumorphiques (relief extrudé / enfoncé) — intensité marquée. */
export const shadows = {
  /** Élément extrudé du fond (cartes, boutons au repos). */
  raised: `4px 4px 8px ${colors.shadowDark}, -4px -4px 8px ${colors.shadowLight}`,
  /** Élément enfoncé (champs focus, navigation active). */
  inset: `inset 3px 3px 6px ${colors.shadowDark}, inset -3px -3px 6px ${colors.shadowLight}`,
  /** Relief léger pour petits contrôles. */
  raisedSm: `2px 2px 4px ${colors.shadowDark}, -2px -2px 4px ${colors.shadowLight}`,
  /**
   * Enfoncé sur fond primaire vert — ombres teintées (pas le couple beige/blanc)
   * pour un vrai sentiment d’appui.
   */
  primaryInset: `inset 3px 3px 6px rgba(8, 70, 50, 0.45), inset -2px -2px 5px rgba(255, 255, 255, 0.22)`,
} as const;

/** Rayons de bordure cohérents avec le style doux (compacts). */
export const radii = {
  sm: '6px',
  md: '10px',
  lg: '14px',
  pill: '999px',
} as const;

/** Échelle typographique (police Nunito embarquée). */
export const typography = {
  fontFamily: `'Nunito', system-ui, sans-serif`,
  sizeXs: '0.75rem',
  sizeSm: '0.8125rem',
  sizeMd: '0.9375rem',
  sizeLg: '1.125rem',
  sizeXl: '1.35rem',
  sizeHero: '1.65rem',
  weightRegular: 400,
  weightSemiBold: 600,
  weightBold: 700,
} as const;

/** Espacements de base (échelle compacte pour limiter le scroll). */
export const space = {
  xs: '0.2rem',
  sm: '0.4rem',
  md: '0.75rem',
  lg: '1rem',
  xl: '1.5rem',
  xxl: '2rem',
} as const;

/** Hauteur unique des contrôles alignés (inputs + boutons de toolbar). */
export const controlHeight = '2.5rem';

/** Largeur à laquelle la navigation latérale se replie. */
export const breakpoints = {
  sidebarCollapse: 900,
} as const;

export type ColorToken = keyof typeof colors;
