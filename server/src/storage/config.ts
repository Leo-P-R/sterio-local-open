/**
 * Validation de la racine disque des pièces jointes.
 *
 * Le chemin est fourni par le démarrage (`files/` sous le dossier de données).
 * Rien n'est lu dans l'environnement.
 */

/**
 * Refuse une racine vide. Le chemin lui-même n'est pas réécrit :
 * c'est `LocalObjectStorage` qui le résout.
 */
export function assertStorageRootDir(rootDir: string): string {
  if (typeof rootDir !== 'string' || rootDir.trim() === '') {
    throw new Error('Le répertoire racine du stockage local est obligatoire.');
  }
  return rootDir;
}
