/**
 * Texte copié pour le support.
 *
 * Même date que la carte Sauvegardes automatiques : jour, mois, année
 * et heure de l’ordinateur. Rien n’est envoyé.
 */

export interface SupportReportInput {
  appVersion: string;
  platformLabel: string;
  dataDir: string;
  lastSuccessAt: string | null;
  lastResult: 'success' | 'failed' | null;
  lastErrorMessage: string | null;
}

/** « 22/11/2026 à 09:07 », heure locale. Une date illisible est recopiée telle quelle. */
export function formatFrenchDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} à ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Bloc collé dans le presse-papiers.
 * Le résultat reprend le message d’échec déjà affiché dans Paramètres.
 */
export function formatSupportReport(input: SupportReportInput): string {
  const success = input.lastSuccessAt ? formatFrenchDateTime(input.lastSuccessAt) : '« aucune »';
  let result = '« aucune tentative »';
  if (input.lastResult === 'success') {
    result = '« réussie »';
  } else if (input.lastResult === 'failed') {
    const message = input.lastErrorMessage?.trim();
    result = message && message !== '' ? message : 'La sauvegarde automatique a échoué.';
  }
  return [
    'Stério',
    `Version : ${input.appVersion}`,
    `Système : ${input.platformLabel}`,
    `Dossier des données : ${input.dataDir.trim() !== '' ? input.dataDir : '—'}`,
    `Dernière sauvegarde automatique réussie : ${success}`,
    `Dernier résultat : ${result}`,
  ].join('\n');
}
