/**
 * Taille et position de la fenêtre.
 *
 * La taille minimale reste au-dessus du seuil « écran étroit » de l’interface
 * (900 px) pour garder la barre latérale et le téléchargement des étiquettes.
 * Une position mémorisée hors de l’écran visible est ramenée au centre.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Taille d’ouverture quand rien n’est encore mémorisé. */
export const DEFAULT_WINDOW = { width: 1280, height: 800 };

/** En dessous, l’interface passe en tiroir et ne télécharge plus les PDF seule. */
export const MIN_WINDOW = { width: 960, height: 640 };

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return max;
  }
  return Math.min(Math.max(value, min), max);
}

/**
 * Place la fenêtre dans la zone utile d’un écran.
 * `saved` absent : centrée, taille par défaut.
 */
export function placeWindow(saved: Rect | undefined, workArea: Rect): Rect {
  const width = clamp(
    saved?.width ?? DEFAULT_WINDOW.width,
    Math.min(MIN_WINDOW.width, workArea.width),
    workArea.width,
  );
  const height = clamp(
    saved?.height ?? DEFAULT_WINDOW.height,
    Math.min(MIN_WINDOW.height, workArea.height),
    workArea.height,
  );
  let x = saved?.x ?? workArea.x + Math.round((workArea.width - width) / 2);
  let y = saved?.y ?? workArea.y + Math.round((workArea.height - height) / 2);

  const intersects =
    x < workArea.x + workArea.width - 80 &&
    x + width > workArea.x + 40 &&
    y < workArea.y + workArea.height - 40 &&
    y + height > workArea.y + 40;

  if (!intersects) {
    x = workArea.x + Math.round((workArea.width - width) / 2);
    y = workArea.y + Math.round((workArea.height - height) / 2);
  }

  return { x, y, width, height };
}
