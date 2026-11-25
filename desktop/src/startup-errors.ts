/**
 * Texte français d’un échec de démarrage.
 *
 * La fenêtre d’erreur montre ce texte, pas une pile d’appels. Le détail
 * technique reste dans les journaux. Un refus d’ouvrir la base
 * (version PGlite, copie avant mise à jour) est affiché tel quel.
 */

/** Message affiché, déjà en français, sans stack. */
export function describeStartupError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Stério n’a pas pu démarrer. Consultez les journaux, puis relancez l’application.';
  }

  const code = (error as NodeJS.ErrnoException).code;
  if (
    code === 'EACCES' ||
    code === 'EPERM' ||
    code === 'EROFS' ||
    code === 'ENOSPC' ||
    code === 'ENOTDIR' ||
    code === 'EISDIR'
  ) {
    return (
      'Stério ne peut pas écrire dans le dossier des données. ' +
      'Vérifiez les droits d’accès et l’espace disque, puis relancez l’application. ' +
      'Aucune donnée n’a été modifiée.'
    );
  }

  if (error.message.includes('Build client introuvable')) {
    return (
      'L’interface de Stério est absente de cette installation. ' +
      'Réinstallez l’application. Les données existantes n’ont pas été ouvertes.'
    );
  }

  if (/PGlite|VERSION\.json|base de données|n’ouvrira pas/i.test(error.message)) {
    return error.message;
  }

  return (
    'Stério n’a pas pu démarrer. Consultez les journaux, puis relancez l’application. ' +
    'Ne supprimez pas le dossier des données.'
  );
}
