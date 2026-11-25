/**
 * Pages locales affichées avant que le serveur ne serve l’interface.
 *
 * Le démarrage montre un écran court, pas une fenêtre blanche. En cas
 * d’échec, la page explique quoi faire et propose d’ouvrir les journaux.
 * Le lien `sterio://journaux` n’est pas une navigation : le process
 * principal l’intercepte. Pas de preload, pas d’IPC.
 *
 * Les couleurs reprennent la palette du thème (fond `#F9F9F6`, texte
 * `#172621`, accent `#10B77F`). Cette page ne peut pas importer les jetons
 * du client : elle s’affiche justement quand l’application n’a pas démarré.
 */

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const FRAME = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TITLE</title>
  <style>
    body { font-family: "Segoe UI", system-ui, sans-serif; background: #F9F9F6; color: #172621;
      min-height: 100vh; display: flex; align-items: center; justify-content: center; margin: 0; padding: 1.5rem; }
    main { max-width: 38rem; }
    h1 { font-size: 1.45rem; margin: 0 0 0.75rem; }
    p { line-height: 1.5; margin: 0 0 0.75rem; }
    a { display: inline-block; margin-top: 0.5rem; background: #10B77F; color: #fff; text-decoration: none;
      font-weight: 700; padding: 0.65rem 1rem; border-radius: 0.7rem; }
    a:focus { outline: 2px solid #172621; outline-offset: 2px; }
  </style>
</head>
<body>
  <main>
    BODY
  </main>
</body>
</html>`;

function page(title: string, body: string): string {
  return FRAME.replace('TITLE', escapeHtml(title)).replace('BODY', body);
}

/** Écran bref pendant l’ouverture de la base. */
export function renderSplashHtml(): string {
  return page(
    'Démarrage de Stério',
    '<h1>Démarrage de Stério…</h1><p>Ouverture de la base locale. Cela peut prendre quelques secondes.</p>',
  );
}

/**
 * Écran d’échec. `message` est déjà en français.
 * Le lien ouvre le dossier des journaux via le process principal.
 */
export function renderErrorHtml(message: string): string {
  const safe = escapeHtml(message).replaceAll('\n', '<br>');
  return page(
    'Stério ne peut pas démarrer',
    `<h1>Stério ne peut pas démarrer</h1>
     <p>${safe}</p>
     <p>Ouvrez les journaux pour le détail technique, puis relancez Stério. Ne supprimez pas le dossier des données.</p>
     <p><a href="sterio://journaux">Ouvrir le dossier des journaux</a></p>`,
  );
}
