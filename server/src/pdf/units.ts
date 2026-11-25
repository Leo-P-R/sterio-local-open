/**
 * Conversions d’unités et helpers typographiques pour les PDF Stério.
 *
 * 1 point PDF = 1/72 pouce ; 1 pouce = 25,4 mm.
 */

/** Facteur mm → points PDF. */
const MM_TO_PT = 72 / 25.4;

/** Convertit des millimètres en points PDF. */
export function mmToPt(mm: number): number {
  return mm * MM_TO_PT;
}

/** Formate une date ISO `YYYY-MM-DD` en `JJ/MM/AAAA` pour affichage PDF. */
export function formatDateFrPdf(isoDate: string): string {
  const datePart = isoDate.slice(0, 10);
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) {
    return isoDate;
  }
  return `${d}/${m}/${y}`;
}

/** Police mesurable (pdf-lib PDFFont ou stub de test). */
export interface MeasurableFont {
  widthOfTextAtSize: (text: string, size: number) => number;
}

/**
 * Réduit la taille de police jusqu’à ce que le texte tienne dans maxWidth.
 * Ne tronque jamais : s’arrête à minSize même si le texte dépasse encore
 * (le caller doit alors wrapping / 2 lignes).
 */
export function fitFontSize(
  text: string,
  font: MeasurableFont,
  preferredSize: number,
  maxWidth: number,
  minSize: number,
): number {
  let size = preferredSize;
  while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
    size -= 0.2;
  }
  return Math.max(minSize, size);
}

/**
 * Tronque avec ellipse — dernier recours uniquement pour noms dispositif / stérilisateur.
 * Interdit pour identifiant, DLU, n° de cycle et date.
 */
export function truncateToWidth(
  text: string,
  font: MeasurableFont,
  size: number,
  maxWidth: number,
): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) {
    return text;
  }
  let truncated = text;
  while (truncated.length > 1) {
    truncated = truncated.slice(0, -1);
    const candidate = `${truncated}…`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      return candidate;
    }
  }
  return '…';
}

/**
 * Découpe un texte en lignes qui tiennent dans maxWidth (mots, puis caractères).
 * Ne tronque pas : un mot trop long est découpé caractère par caractère.
 */
export function wrapTextToLines(
  text: string,
  font: MeasurableFont,
  size: number,
  maxWidth: number,
): string[] {
  if (!text) {
    return [''];
  }
  if (font.widthOfTextAtSize(text, size) <= maxWidth) {
    return [text];
  }

  const lines: string[] = [];
  const words = text.split(/\s+/).filter(Boolean);
  let current = '';

  const pushCurrent = () => {
    if (current) {
      lines.push(current);
      current = '';
    }
  };

  /** Découpe un mot trop large caractère par caractère. */
  const breakLongWord = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      const candidate = chunk + ch;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        chunk = candidate;
      } else {
        if (chunk) {
          lines.push(chunk);
        }
        chunk = ch;
      }
    }
    current = chunk;
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      pushCurrent();
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
      } else {
        breakLongWord(word);
      }
    }
  }
  pushCurrent();
  return lines.length > 0 ? lines : [''];
}

/**
 * Découpe un identifiant unique pour tenir en largeur (préfère les tirets).
 * Ne tronque jamais : réduit d’abord la police, puis wrappe.
 */
export function wrapUniqueId(
  uniqueId: string,
  font: MeasurableFont,
  preferredSize: number,
  maxWidth: number,
  minSize: number,
): { size: number; lines: string[] } {
  let size = fitFontSize(uniqueId, font, preferredSize, maxWidth, minSize);
  if (font.widthOfTextAtSize(uniqueId, size) <= maxWidth) {
    return { size, lines: [uniqueId] };
  }

  // Essai de découpe aux tirets (format AAAAMMJJ-SXX-CCC-NN).
  const segments = uniqueId.split('-');
  if (segments.length > 1) {
    const lines: string[] = [];
    let current = segments[0]!;
    for (let i = 1; i < segments.length; i += 1) {
      const candidate = `${current}-${segments[i]}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = segments[i]!;
      }
    }
    lines.push(current);
    // Si une ligne dépasse encore, wrap caractère par caractère.
    const finalLines = lines.flatMap((line) =>
      wrapTextToLines(line, font, size, maxWidth),
    );
    return { size, lines: finalLines };
  }

  return { size, lines: wrapTextToLines(uniqueId, font, size, maxWidth) };
}
