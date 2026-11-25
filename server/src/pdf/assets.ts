/**
 * Dossier des polices et de la marque PDF.
 *
 * Le chemin est injecté par le démarrage (ou par le helper de test).
 * Ce module ne le déduit pas de l'emplacement du code.
 */

let assetsDir: string | null = null;

/**
 * Mémorise le dossier `assets` (polices dans `fonts/`, marque à la racine).
 * Un second appel avec le même chemin ne change rien.
 */
export function configurePdfAssets(dir: string): void {
  if (typeof dir !== 'string' || dir.trim() === '') {
    throw new Error('Le dossier des ressources PDF est obligatoire.');
  }
  assetsDir = dir;
}

/** Dossier configuré, ou une erreur explicite si le démarrage ne l'a pas fait. */
export function getPdfAssetsDir(): string {
  if (!assetsDir) {
    throw new Error(
      'Les ressources PDF ne sont pas configurées. Le démarrage doit fournir le dossier des polices et de la marque.',
    );
  }
  return assetsDir;
}
