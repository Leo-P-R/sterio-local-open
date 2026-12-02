# Stério

Stério est une application de bureau pour la traçabilité de la stérilisation
des dispositifs médicaux dans un cabinet dentaire. Elle est gratuite, sans
compte et sans paiement. Les données restent sur l’ordinateur du cabinet.

On y enregistre les dispositifs, les stérilisateurs et les opérateurs, puis
chaque cycle : composition de la charge, contrôle de conformité, étiquettes
à imprimer et historique. Un cycle non conforme est conservé, sans étiquette.
Les dossiers de traçabilité et les rapports s’impriment ou s’enregistrent en PDF.

Le code source est sur <https://github.com/Leo-P-R/sterio-local-open>,
sous licence [AGPL-3.0-only](LICENSE). Le nom « Stério » et le logo ne sont
pas couverts par cette licence.

## Captures

Le tableau de bord rassemble les cycles du cabinet.

![Le tableau de bord : les cycles du cabinet, au même endroit.](client/captures/01-tableau-de-bord.png)

Le catalogue décrit les dispositifs médicaux du cabinet.

![Le catalogue des dispositifs médicaux du cabinet.](client/captures/02-dispositifs.png)

Un cycle se compose avant d’être validé.

![La composition d’un cycle, avant la validation.](client/captures/03-etiquettes.png)

Un cycle conforme garde ses étiquettes prêtes à imprimer.

![Un cycle conforme, avec ses étiquettes prêtes à imprimer.](client/captures/04-cycle.png)

Les paramètres règlent le format des étiquettes et les sauvegardes du poste.

![Les paramètres : format des étiquettes et sauvegardes du poste.](client/captures/06-parametres.png)

## Installer

### Windows

Installez Stério depuis le Microsoft Store. L’application est gratuite,
et le Store la met à jour.

<https://apps.microsoft.com/detail/9plrt0qchtwh?hl=fr-FR&gl=FR>

### macOS

Téléchargez `Sterio-mac-universal.dmg` (Mac Apple Silicon et Mac Intel)
depuis <https://sterio.cloud/telechargement>, avec Safari ou Chrome.

La première ouverture demande une confirmation : la signature est ad hoc,
et Apple ne l’a pas notariée. Les étapes sont dans
[docs/utilisateur/installation-mac.md](docs/utilisateur/installation-mac.md).

Il n’y a pas de mise à jour automatique. L’application signale une version
plus récente et ouvre la page de téléchargement. On remplace alors
l’application en glissant le nouveau fichier dans le dossier Applications.
Les données ne bougent pas.

Sur macOS, Stério interroge la release publique une fois par jour pour
savoir si une version plus récente existe. Elle ne télécharge pas le
fichier elle-même. Aucune autre requête ne sort de l’ordinateur, et il
n’y a pas de télémétrie. Windows reçoit ses mises à jour par le Store
et ne fait pas cette interrogation.

## Où sont les données

Un ordinateur correspond à un cabinet. Le dossier exact est affiché dans
Paramètres → À propos.

| Système | Dossier | À la désinstallation |
|---|---|---|
| macOS | `~/Library/Application Support/Sterio/sterio-data/` | Conservé |
| Windows (Store) | dossier du paquet, sous `%LOCALAPPDATA%\Packages\` | Supprimé par Windows |
| Linux (développement) | `~/.config/Sterio/sterio-data/` | Conservé |

Ce dossier contient la base, les pièces jointes, les journaux et les
réglages propres au poste.

Les PDF ouverts par Imprimer sont des fichiers temporaires dans
`impressions/`, retirés au bout de 24 heures. Rien d’autre de ce dossier
n’est supprimé.

## Sauvegardes

Les sauvegardes automatiques sont des archives ZIP dans
`Documents/Sterio/Sauvegardes`. Dix archives sont conservées par défaut.
Paramètres permet d’en garder de 3 à 60, ou de changer de dossier.
L’export manuel produit le même format d’archive.

Sous Windows, ces archives restent dans Documents après la
désinstallation de l’application. Au lancement suivant, Stério propose
de les restaurer.

Avant un import, une sauvegarde est écrite. Les données en place ne sont
pas remplacées sans cette copie.

## Développement

Prérequis : Node.js 22 ou plus récent. La CI utilise Node.js 24.
Pas de Docker, pas de Postgres à installer, pas de fichier `.env`.

```bash
npm install
npm run dev
```

- Serveur : <http://127.0.0.1:3001>
- Interface : <http://localhost:5173>

Les données de ce mode vont dans `./data`. Supprimer ce dossier remet
l’application de développement à zéro.

```bash
npm run lint
npm test
npm run build
npm run desktop    # fenêtre Electron
npm run pack       # application empaquetée dans release/
npm run test:e2e   # Playwright sur l’application empaquetée
```

`npm run pack:appx` produit le paquet Microsoft Store. Cette commande
ne fonctionne que sur Windows. Elle ne signe pas le paquet.

## Licence et marque

Le code source est distribué sous la licence **AGPL-3.0-only**. Le texte
intégral est dans [LICENSE](LICENSE).

Les composants tiers embarqués dans l’application sont listés dans
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Leurs licences restent
les leurs.

Le nom « Stério » et le logo sont une marque. La licence du code
n’autorise pas à les reprendre pour désigner un autre produit.

## Signalement

Une faille se signale en privé. La marche à suivre est dans
[SECURITY.md](SECURITY.md).
