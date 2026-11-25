# Installer Stério sur un Mac

Stério s’installe depuis le fichier `Sterio-mac-universal.dmg`. Ce fichier
contient l’application pour les Mac Apple Silicon et les Mac Intel. Il ne
contient pas les données du cabinet.

## Télécharger

Téléchargez `Sterio-mac-universal.dmg` avec Safari ou Chrome, depuis
la page <https://sterio.cloud/telechargement>.

Le contrôle de macOS ne s’applique qu’à un fichier téléchargé par un
navigateur. Un envoi par AirDrop ou une copie depuis une clé USB ne
déclenche pas les mêmes étapes : la première ouverture ne se passe alors
pas comme décrit ci-dessous.

## Installer

1. Ouvrez le DMG.
2. Glissez Stério dans le dossier Applications.

## Première ouverture

macOS refuse la première ouverture.

- macOS 15 et les versions suivantes : Réglages Système → Confidentialité
  et sécurité → **Ouvrir quand même**.
- Versions antérieures : clic droit sur l’application → **Ouvrir**.

Confirmez. Les ouvertures suivantes ne redemandent pas cette confirmation.

## Pourquoi macOS affiche cet avertissement

Stério est signé de façon ad hoc. Apple n’a pas notarié cette signature.
Au premier lancement d’un fichier téléchargé, macOS demande donc une
confirmation dans Confidentialité et sécurité.

## Mettre à jour

Ouvrez le nouveau DMG et glissez Stério dans Applications, à la place de
l’application déjà présente.

Les données ne bougent pas. Elles restent dans :

`~/Library/Application Support/Sterio/sterio-data/`

Les sauvegardes automatiques restent dans `Documents/Sterio/Sauvegardes`.

## Nouvelle version

L’application signale une nouvelle version et ouvre
<https://sterio.cloud/telechargement>. Il n’y a pas de mise à jour
automatique : on remplace l’application comme ci-dessus.
