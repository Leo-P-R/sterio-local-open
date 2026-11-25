/**
 * Validations côté client pour les formulaires de paramétrage.
 *
 * Utilise `Number()` puis `Number.isInteger()` pour refuser les valeurs
 * non entières (ex. « 1.5 », « abc ») au lieu de les tronquer silencieusement.
 */

/** Résultat d’analyse d’un entier saisi par l’utilisateur. */
export type StrictIntegerResult =
  | { ok: true; value: number }
  | { ok: false; message: string };

/**
 * Convertit une chaîne en entier strict ou renvoie un message d’erreur français.
 */
export function parseStrictInteger(raw: string): StrictIntegerResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      ok: false,
      message: 'La valeur doit être un nombre entier.',
    };
  }

  const num = Number(trimmed);
  if (Number.isNaN(num) || !Number.isInteger(num)) {
    return {
      ok: false,
      message: 'La valeur doit être un nombre entier.',
    };
  }

  return { ok: true, value: num };
}
