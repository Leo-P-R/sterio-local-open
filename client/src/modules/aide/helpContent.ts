/**
 * Texte de la page Aide.
 *
 * Les phrases affichées sont celles validées pour l’écran. La recherche
 * lit ces chaînes, plus le barème de DLU déjà présent dans l’application.
 */

export type HelpBlock =
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'dlu' };

export interface HelpEntry {
  id: string;
  question: string;
  blocks: HelpBlock[];
}

export interface GlossaryEntry {
  term: string;
  text: string;
}

export interface HelpSection {
  id: string;
  title: string;
  /** Étapes numérotées, pour Premiers pas. */
  steps?: string[];
  /** Phrase d’introduction, avant une liste. */
  intro?: string;
  /** Liste simple, hors questions repliables. */
  bullets?: string[];
  entries?: HelpEntry[];
  glossary?: GlossaryEntry[];
}

/** Adresse de support affichée et seule destination mailto autorisée. */
export const SUPPORT_EMAIL = 'bonjour@sterio.cloud';

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: 'premiers-pas',
    title: 'Premiers pas',
    steps: [
      'Créez les dispositifs : nom, catégorie, DLU en jours.',
      'Créez les stérilisateurs. Indiquez le dernier numéro affiché par la machine. Stério attribue un code court (S01, S02…) que vous ne pouvez pas modifier.',
      'Créez les opérateurs : un nom suffit.',
      'Réglez les étiquettes dans Paramètres : largeur, hauteur, « Type de code », puis regardez l’aperçu. La taille de départ est 32 × 57 mm.',
      'Enregistrez le premier cycle dans Étiquettes. « Imprimer les étiquettes » ouvre le PDF. Collez une étiquette sur chaque sachet.',
    ],
  },
  {
    id: 'tracabilite',
    title: 'Traçabilité au cabinet',
    entries: [
      {
        id: 'a-quoi-sert-la-tracabilite',
        question: 'Qu’est-ce que la traçabilité de la stérilisation, et pourquoi la tenir ?',
        blocks: [
          {
            type: 'p',
            text: 'La traçabilité, c’est garder la trace de chaque stérilisation : quel dispositif, quel jour, quel autoclave, quel numéro de cycle, quelle personne, et si le cycle a été enregistré comme conforme.',
          },
          {
            type: 'p',
            text: 'Stério sert à tenir cette trace au cabinet : cycles, étiquettes, photos de tests, rapports PDF et dossiers patient.',
          },
        ],
      },
      {
        id: 'tracabilite-ascendante',
        question: 'Qu’est-ce que la traçabilité ascendante ?',
        blocks: [
          {
            type: 'p',
            text: 'Partir d’un patient et retrouver quels instruments ont été utilisés, et comment ils ont été stérilisés.',
          },
          {
            type: 'p',
            text: 'Avec Stério : l’étiquette collée sur le sachet porte un identifiant. La douchette l’inscrit dans le logiciel patient. Plus tard, cet identifiant se retrouve sur la fiche du cycle (Tableau de bord, « Détail ») et, si vous en avez fait un, dans le dossier de traçabilité.',
          },
        ],
      },
      {
        id: 'tracabilite-descendante',
        question: 'Qu’est-ce que la traçabilité descendante ?',
        blocks: [
          {
            type: 'p',
            text: 'Partir d’un cycle et retrouver quels patients ont reçu ces instruments.',
          },
          {
            type: 'p',
            text: 'Stério montre le cycle, sa charge et les identifiants. Il ne connaît pas les patients : ce lien est dans le logiciel patient, là où la douchette a inscrit l’identifiant. En cas de doute sur un cycle, notez les identifiants affichés sur sa fiche, puis cherchez-les dans le logiciel patient.',
          },
        ],
      },
      {
        id: 'relier-dossier-patient',
        question: 'Comment relier un instrument au dossier du patient ?',
        blocks: [
          {
            type: 'p',
            text: 'Imprimez l’étiquette, collez-la sur le sachet, puis scannez-la avec la douchette dans le logiciel patient. Le code contient uniquement l’identifiant, par exemple 20260729-S01-158-04. C’est ce texte qui s’inscrit dans le dossier.',
          },
          { type: 'p', text: 'Stério ne se connecte pas au logiciel patient.' },
        ],
      },
      {
        id: 'identifiant',
        question: 'Que signifie l’identifiant imprimé sous le code ?',
        blocks: [
          { type: 'p', text: 'Il a la forme AAAAMMJJ-SXX-CCC-NN.' },
          {
            type: 'ul',
            items: [
              'AAAAMMJJ : date du cycle. 20260729 est le 29/07/2026.',
              'SXX : code court du stérilisateur, par exemple S01. Deux autoclaves peuvent avoir le même numéro de cycle le même jour : le code court les distingue.',
              'CCC : numéro de cycle, écrit en entier, sans être coupé.',
              'NN : numéro de l’exemplaire dans la charge. Il recommence à 01 à chaque cycle. 04 est le quatrième exemplaire.',
            ],
          },
          { type: 'p', text: 'Exemple : 20260729-S01-158-04.' },
        ],
      },
      {
        id: 'une-etiquette-par-instrument',
        question: 'Pourquoi une étiquette par instrument, et pas une par cycle ?',
        blocks: [
          {
            type: 'p',
            text: 'Chaque exemplaire de la charge reçoit son propre identifiant, et donc sa propre étiquette. Trois turbines, ce sont trois pages dans le PDF.',
          },
          {
            type: 'p',
            text: 'Une seule étiquette pour tout le cycle ne permettrait pas de distinguer un sachet d’un autre au moment du scan.',
          },
          {
            type: 'p',
            text: 'Le cycle de test est l’exception : une seule étiquette, sans identifiant et sans code à scanner. Un cycle non conforme n’a aucune étiquette.',
          },
        ],
      },
      {
        id: 'calculer-la-dlu',
        question: 'Comment calculer la DLU ?',
        blocks: [{ type: 'dlu' }],
      },
      {
        id: 'duree-conservation',
        question: 'Combien de temps garder l’historique ?',
        blocks: [
          {
            type: 'p',
            text: 'Stério ne supprime pas les cycles, les dossiers ni les pièces jointes de lui-même. Un cycle ou un dossier ne part que si vous le supprimez.',
          },
          {
            type: 'p',
            text: 'La rotation des sauvegardes automatiques est autre chose : elle ne retire que d’anciens fichiers sterio-sauvegarde-*.zip dans le dossier choisi, quand le nombre conservé est dépassé. Le nombre de départ est 10. Vous pouvez le régler de 3 à 60.',
          },
        ],
      },
      {
        id: 'quand-creer-un-dossier',
        question: 'Quand créer un dossier de traçabilité patient, et que contient-il ?',
        blocks: [
          {
            type: 'p',
            text: 'Le dossier de traçabilité regroupe tous les dispositifs stérilisés que vous avez utilisés pour un patient. D’abord, retrouvez dans votre logiciel métier le dossier du patient. Ensuite, reportez les codes que vous avez saisis dans son dossier (les codes scannés avec votre douchette) dans Stério, sur l’outil de création de dossier de traçabilité. Ajoutez le nom du patient, le prénom, et sa date de naissance. Enfin, Stério va générer un dossier de traçabilité complet utilisable en cas de demande ou de contrôle.',
          },
        ],
      },
    ],
  },
  {
    id: 'quotidien',
    title: 'Utiliser Stério au quotidien',
    entries: [
      {
        id: 'numero-de-cycle-different',
        question: 'Le numéro de cycle proposé ne correspond pas à celui de la machine.',
        blocks: [
          {
            type: 'p',
            text: 'Rendez-vous sur l’onglet « Stérilisateurs » et corrigez le numéro de cycle actuel de votre autoclave. Par exemple, si 50 cycles ont déjà été réalisés, indiquez 50. Le prochain cycle enregistré dans Stério sera 51, puis 52, ainsi de suite.',
          },
        ],
      },
      {
        id: 'modifier-ou-supprimer',
        question:
          'J’ai fait une erreur dans un cycle : puis-je le modifier ou le supprimer ? Que deviennent les étiquettes déjà imprimées ?',
        blocks: [
          {
            type: 'p',
            text: 'Oui. Sur la fiche, via les boutons « Modifier » ou « Supprimer ». Si un cycle est supprimé, le cycle, ses exemplaires et ses pièces jointes sont retirés définitivement. Un dossier de traçabilité déjà généré conserve ce qu’il avait figé. « Modifier » peut changer la date, le numéro, le stérilisateur, l’opérateur, la charge et le statut. Les étiquettes seront aussi corrigées selon les modifications saisies.',
          },
        ],
      },
      {
        id: 'reimprimer',
        question: 'Comment réimprimer les étiquettes d’un ancien cycle ?',
        blocks: [
          {
            type: 'p',
            text: 'Ouvrez le cycle (Tableau de bord, « Détail »). « Imprimer les étiquettes » rouvre le PDF dans le lecteur. Pour un cycle de test, le bouton est « Imprimer l’étiquette ».',
          },
          {
            type: 'p',
            text: 'Le PDF reprend les identifiants, le nom du dispositif et la DLU figés au cycle. Le nom du stérilisateur est celui du catalogue au moment de l’impression. La taille et le type de code sont ceux des Paramètres à ce moment-là, pas forcément ceux du jour du cycle.',
          },
          { type: 'p', text: 'Un cycle non conforme n’a pas ce bouton.' },
        ],
      },
      {
        id: 'cycle-non-conforme',
        question: 'Que se passe-t-il pour un cycle non conforme ?',
        blocks: [
          {
            type: 'p',
            text: 'À l’étape 3, si la case « Je confirme que les 5 points ci-dessus sont respectés » n’est pas cochée, le motif est obligatoire. Le bouton est « Enregistrer comme non conforme ».',
          },
          {
            type: 'p',
            text: 'Le cycle est gardé, avec sa charge et son motif. Aucune étiquette et aucun identifiant ne sont créés. Le numéro du stérilisateur avance quand même : le cycle machine a eu lieu.',
          },
          {
            type: 'p',
            text: 'On le retrouve avec le filtre Statut « Non conforme ». Le rapport PDF reste disponible.',
          },
        ],
      },
      {
        id: 'plusieurs-autoclaves',
        question: 'J’ai plusieurs autoclaves : comment les distinguer ?',
        blocks: [
          {
            type: 'p',
            text: 'Créez un stérilisateur par machine, avec son nom. Stério ajoute un code court, visible dans la liste et sur la fiche, non modifiable : S01, S02, et ainsi de suite.',
          },
          {
            type: 'p',
            text: 'Ce code est le segment SXX de l’identifiant. À l’enregistrement d’un cycle, vous choisissez le stérilisateur. Chaque machine a son propre « Numéro du cycle actuel ».',
          },
        ],
      },
      {
        id: 'archiver-un-dispositif',
        question: 'Un dispositif n’est plus utilisé : faut-il le supprimer ?',
        blocks: [
          {
            type: 'p',
            text: 'Non. Archivez-le. Le bouton est « Archiver », puis « Réactiver » s’il redevient utilisé. Un dispositif archivé n’est plus proposé dans Étiquettes. Il reste lisible dans les cycles déjà enregistrés. Changer son nom dans le catalogue ne change pas le nom déjà figé sur ces cycles.',
          },
          {
            type: 'p',
            text: 'La même action existe pour un stérilisateur et pour un opérateur. On ne peut pas réutiliser un stérilisateur ou un opérateur archivé sur un cycle.',
          },
        ],
      },
      {
        id: 'taille-etiquette',
        question:
          'Quelle taille d’étiquette choisir, et pourquoi certaines informations disparaissent sur les petites étiquettes ?',
        blocks: [
          {
            type: 'p',
            text: 'La taille de départ est 32 × 57 mm. Le petit côté peut aller de 20 à 100 mm, le grand côté de 30 à 150 mm. « Pivoter » échange largeur et hauteur.',
          },
          {
            type: 'p',
            text: 'L’aperçu des Paramètres montre ce que le PDF imprimera, pour un exemple. L’aide à côté du titre « Aperçu » dit :',
          },
          {
            type: 'p',
            text: '« Si la taille d’étiquette est réduite, certaines informations ne s’afficheront pas dessus. L’étiquette affiche toujours au minimum le code (QR Code, Data Matrix ou Code 128), l’identifiant unique (qui contient la date et le numéro de cycle), le nom du dispositif et la DLU. »',
          },
          {
            type: 'p',
            text: 'Selon la taille et le type de code, la ligne « Stérilisé le … », « Cycle n° … » ou le nom du stérilisateur peuvent être absents. Regardez l’aperçu avant d’imprimer une série.',
          },
        ],
      },
      {
        id: 'quel-code',
        question: 'QR Code, Data Matrix ou Code 128 : lequel choisir ?',
        blocks: [
          {
            type: 'p',
            text: 'Celui que votre douchette lit. Les trois contiennent le même identifiant. Le choix est dans Paramètres, « Type de code » : « QR Code », « Data Matrix », « Code 128 Auto ». QR Code est le type de départ.',
          },
          {
            type: 'p',
            text: 'Stério n’impose pas de marque de douchette ni d’imprimante. Le type n’est pas gravé dans le cycle : une réimpression utilise le type actuellement choisi.',
          },
        ],
      },
    ],
  },
  {
    id: 'sauvegardes',
    title: 'Sauvegardes et données',
    entries: [
      {
        id: 'ou-sont-les-donnees',
        question: 'Où sont mes données ?',
        blocks: [
          {
            type: 'p',
            text: 'Sur cet ordinateur, dans le dossier indiqué par Paramètres, carte « À propos », ligne « Données ». Le bouton « Ouvrir le dossier des données » l’ouvre. Le menu Aide de la fenêtre a la même action : « Ouvrir le dossier des données ».',
          },
          {
            type: 'p',
            text: 'Sur Mac, ce dossier est ~/Library/Application Support/Sterio/sterio-data/.',
          },
          {
            type: 'p',
            text: 'Les sauvegardes automatiques ne sont pas dans ce dossier. Par défaut elles sont dans Documents/Sterio/Sauvegardes. Le chemin exact est dans Paramètres, carte « Sauvegardes automatiques ».',
          },
        ],
      },
      {
        id: 'sauvegardes-automatiques',
        question: 'Comment fonctionnent les sauvegardes automatiques ?',
        blocks: [
          {
            type: 'p',
            text: 'Elles sont activées au départ. Stério vérifie le dossier régulièrement et écrit une archive au plus toutes les 20 heures, seulement si le cabinet contient déjà quelque chose (un dispositif, un stérilisateur, un opérateur, un cycle ou un dossier). Un cabinet encore vide n’est pas archivé tout seul.',
          },
          {
            type: 'p',
            text: 'Le fichier s’appelle sterio-sauvegarde-AAAAMMJJ-HHMMSS.zip. « Sauvegarder maintenant » en écrit un sans attendre les 20 heures. Le message de succès est « Sauvegarde enregistrée. »',
          },
          {
            type: 'p',
            text: 'Quand le nombre conservé est dépassé, seuls les fichiers sterio-sauvegarde-*.zip de ce dossier sont retirés. Rien d’autre.',
          },
        ],
      },
      {
        id: 'sauvegardes-cloud',
        question: 'Comment sauvegarder dans le cloud ?',
        blocks: [
          {
            type: 'p',
            text: 'Stério n’envoie rien à un service en ligne. Choisissez, dans « Sauvegardes automatiques », un dossier déjà synchronisé par votre outil habituel (Google Drive, OneDrive, iCloud, ou un autre). « Choisir un dossier », puis « Enregistrer ».',
          },
          {
            type: 'p',
            text: 'Les archives écrites dans ce dossier suivent la synchronisation de cet outil. Stério ne s’y connecte pas.',
          },
        ],
      },
      {
        id: 'sauvegarde-ou-historique',
        question:
          'Quelle différence entre « Enregistrer la sauvegarde » et « Enregistrer l’historique » ?',
        blocks: [
          {
            type: 'p',
            text: '« Enregistrer la sauvegarde » produit l’archive qui sert à restaurer Stério : les données du cabinet et les pièces jointes. On peut aussi restaurer un fichier sterio-sauvegarde-*.zip.',
          },
          {
            type: 'p',
            text: '« Enregistrer l’historique » produit une archive à lire hors de Stério : un PDF par cycle, les pièces jointes, et un fichier index.csv. Elle ne se restaure pas. La préparation peut durer si l’historique est long. L’écran demande de ne pas fermer la page pendant la génération.',
          },
        ],
      },
      {
        id: 'nouvel-ordinateur',
        question: 'Comment passer sur un nouvel ordinateur ?',
        blocks: [
          {
            type: 'p',
            text: 'Sur l’ancien : « Enregistrer la sauvegarde », ou prenez un fichier sterio-sauvegarde-*.zip. Installez Stério sur le nouveau. Paramètres, « Restauration Stério », « Choisir une archive », « Restaurer la sauvegarde », puis « Restaurer définitivement ».',
          },
          {
            type: 'p',
            text: 'La restauration remplace tout le cabinet de destination. Elle ne fusionne pas. Les réglages de la fenêtre et le dossier de sauvegardes automatiques ne font pas partie de l’archive : ils restent ceux du nouvel ordinateur.',
          },
        ],
      },
      {
        id: 'restaurer',
        question: 'Comment restaurer une sauvegarde, et qu’est-ce que ça remplace ?',
        blocks: [
          {
            type: 'p',
            text: 'Sur votre ancien ordinateur, réalisez une dernière sauvegarde. Puis, récupérez le fichier de type sterio-sauvegarde-*.zip. Sur votre nouvel ordinateur, importez votre traçabilité depuis ce même fichier. Attention : importer une sauvegarde « écrase » et supprime définitivement la traçabilité déjà commencée sur le nouvel ordinateur. Les sauvegardes ne s’additionnent pas.',
          },
        ],
      },
      {
        id: 'desinstaller-windows',
        question: 'Que se passe-t-il si je désinstalle Stério sur Windows ?',
        blocks: [
          {
            type: 'p',
            text: 'La désinstallation depuis le Microsoft Store supprime l’application et le dossier des données qui va avec elle. Les archives déjà écrites dans Documents/Sterio/Sauvegardes restent : ce dossier est en dehors de l’application.',
          },
          {
            type: 'p',
            text: 'À la réinstallation, le cabinet est vide. Si une archive sterio-sauvegarde-*.zip est dans Documents/Sterio/Sauvegardes, Stério propose de la restaurer. Si vous aviez choisi un autre dossier, ce choix est perdu avec l’application : reprenez l’archive avec « Choisir une archive ».',
          },
          {
            type: 'p',
            text: 'Sur Mac, retirer Stério du dossier Applications ne vide pas ~/Library/Application Support/Sterio/sterio-data/ ni Documents/Sterio/Sauvegardes.',
          },
        ],
      },
      {
        id: 'plusieurs-postes',
        question: 'Peut-on utiliser Stério sur plusieurs postes du cabinet ?',
        blocks: [
          {
            type: 'p',
            text: 'Non. Un ordinateur correspond à un cabinet. Stério ne synchronise pas plusieurs postes. Pour changer de machine, restaurez une sauvegarde. Deux postes qui travailleraient en parallèle auraient deux historiques distincts.',
          },
        ],
      },
      {
        id: 'donnees-et-internet',
        question: 'Stério envoie-t-il mes données sur Internet ?',
        blocks: [
          {
            type: 'p',
            text: 'Non. Les cycles, les photos et les sauvegardes restent sur l’ordinateur, ou dans le dossier que vous avez choisi s’il est synchronisé par un autre logiciel.',
          },
          {
            type: 'p',
            text: 'La seule lecture réseau de l’application est sur Mac : savoir si une version plus récente est publiée. Aucune donnée du cabinet n’est envoyée pour cela. Si le Mac est hors ligne, Stério fonctionne quand même. Windows ne fait pas cette vérification.',
          },
        ],
      },
    ],
  },
  {
    id: 'installation',
    title: 'Installation et mises à jour',
    entries: [
      {
        id: 'installer',
        question: 'Comment installer Stério sur Windows, sur Mac ?',
        blocks: [
          { type: 'p', text: 'Sur Windows, installez Stério depuis le Microsoft Store.' },
          {
            type: 'p',
            text: 'Sur Mac, téléchargez Sterio-mac-universal.dmg avec Safari ou Chrome, depuis la page https://sterio.cloud/telechargement. Ouvrez le DMG, puis glissez Stério dans le dossier Applications. Le fichier d’installation ne contient pas les données du cabinet.',
          },
        ],
      },
      {
        id: 'premiere-ouverture-mac',
        question: 'macOS refuse d’ouvrir Stério à la première ouverture.',
        blocks: [
          {
            type: 'p',
            text: 'C’est prévu la première fois, pour un DMG téléchargé par un navigateur. Stério est signé de façon ad hoc. Apple n’a pas notarié cette signature.',
          },
          {
            type: 'ul',
            items: [
              'macOS 15 et les versions suivantes : Réglages Système, Confidentialité et sécurité, « Ouvrir quand même ».',
              'Versions antérieures : clic droit sur l’application, « Ouvrir ».',
            ],
          },
          {
            type: 'p',
            text: 'Confirmez. Les ouvertures suivantes ne redemandent pas cette confirmation.',
          },
          {
            type: 'p',
            text: 'Un envoi par AirDrop ou une copie depuis une clé USB ne déclenche pas les mêmes étapes.',
          },
        ],
      },
      {
        id: 'mettre-a-jour',
        question: 'Comment mettre Stério à jour sur Windows, sur Mac ?',
        blocks: [
          {
            type: 'p',
            text: 'Sur Windows, la mise à jour passe par le Microsoft Store. Stério n’affiche pas de bandeau de version sur Windows.',
          },
          {
            type: 'p',
            text: 'Sur Mac, il n’y a pas de mise à jour automatique. Le bandeau « Version … disponible » et le bouton « Télécharger » ouvrent https://sterio.cloud/telechargement. Vous pouvez aussi, dans Paramètres, carte « À propos », utiliser « Vérifier les mises à jour ». S’il n’y a rien de plus récent, le message est « Vous avez la dernière version. »',
          },
          {
            type: 'p',
            text: 'Ensuite : ouvrez le nouveau DMG et glissez Stério dans Applications, à la place de l’application déjà présente.',
          },
        ],
      },
      {
        id: 'mise-a-jour-et-donnees',
        question: 'Une mise à jour peut-elle effacer mes données ?',
        blocks: [
          {
            type: 'p',
            text: 'Non. Sur Mac, les données restent dans ~/Library/Application Support/Sterio/sterio-data/. Les sauvegardes automatiques restent dans Documents/Sterio/Sauvegardes. Remplacer l’application ne vide pas ces dossiers.',
          },
          {
            type: 'p',
            text: 'Avant d’ouvrir des données déjà utilisées par une version précédente de Stério, l’application copie la base dans le dossier des données, sous avant-mise-a-jour. Ce n’est pas un bouton. Les photos et les réglages du poste ne sont pas dans cette copie. Deux copies au plus sont conservées. S’il n’y a pas encore de base, rien n’est copié. Le dossier des données lui-même n’est pas effacé.',
          },
        ],
      },
      {
        id: 'sans-internet',
        question: 'Stério fonctionne-t-il sans Internet ?',
        blocks: [
          {
            type: 'p',
            text: 'Oui. L’enregistrement des cycles, les étiquettes, les rapports et les sauvegardes sur l’ordinateur n’ont pas besoin du réseau.',
          },
          {
            type: 'p',
            text: 'Sur Mac, seule la recherche d’une nouvelle version a besoin d’Internet. Sans réseau, cette recherche ne bloque pas l’application et n’affiche pas d’erreur à la place de l’écran de travail.',
          },
        ],
      },
    ],
  },
  {
    id: 'depannage',
    title: 'Dépannage',
    entries: [
      {
        id: 'douchette',
        question: 'La douchette écrit de mauvais caractères dans le logiciel patient.',
        blocks: [
          {
            type: 'p',
            text: 'La douchette se comporte comme un clavier : elle « tape » l’identifiant. Si les caractères ne sont pas ceux de l’étiquette (par exemple des symboles à la place des chiffres), le réglage de clavier de la douchette ne correspond pas à celui de l’ordinateur, souvent AZERTY ou QWERTY.',
          },
          {
            type: 'p',
            text: 'Ce réglage se fait sur la douchette, pas dans Stério. Stério n’indique pas de marque. L’identifiant à obtenir est celui imprimé sous le code, fait de chiffres, de lettres S et de tirets.',
          },
        ],
      },
      {
        id: 'etiquette-decalee',
        question: 'L’étiquette imprimée est décalée, coupée ou réduite.',
        blocks: [
          {
            type: 'p',
            text: 'Dans la boîte d’impression du lecteur PDF, imprimez à 100 %, ou « taille réelle », et choisissez le format de papier qui correspond à l’étiquette. Dans Stério, la largeur et la hauteur des Paramètres doivent être les mêmes que celles des étiquettes physiques. L’aperçu montre le contenu, pas le réglage du pilote de l’imprimante.',
          },
          {
            type: 'p',
            text: 'Le menu Affichage, « Taille réelle », concerne la fenêtre de Stério. Il ne règle pas l’impression.',
          },
        ],
      },
      {
        id: 'imprimer-nouvre-rien',
        question: '« Imprimer » n’ouvre rien.',
        blocks: [
          {
            type: 'p',
            text: '« Imprimer » demande au système d’ouvrir le PDF. Si aucun lecteur PDF n’est associé aux fichiers PDF, l’ouverture échoue. Le message affiché est « Impression impossible. »',
          },
          {
            type: 'p',
            text: 'Installez ou choisissez un lecteur PDF par défaut, puis réessayez. « Enregistrer » reste disponible : il copie le fichier sans l’ouvrir.',
          },
        ],
      },
      {
        id: 'ne-demarre-pas',
        question: 'Stério ne démarre pas, ou affiche un écran d’erreur.',
        blocks: [
          {
            type: 'p',
            text: 'L’écran « Stério ne peut pas démarrer » indique la raison, puis : « Ouvrez les journaux pour le détail technique, puis relancez Stério. Ne supprimez pas le dossier des données. »',
          },
          {
            type: 'p',
            text: 'Le lien de cet écran ouvre les journaux. Une fois Stério ouvert, le menu Aide, « Ouvrir les journaux », ouvre le même dossier.',
          },
          {
            type: 'p',
            text: 'Pour écrire au support, copiez les informations indiquées en bas de cette page Aide, et joignez les journaux si on vous le demande. L’adresse est bonjour@sterio.cloud. Rien n’est envoyé tant que vous n’envoyez pas le message vous-même.',
          },
        ],
      },
      {
        id: 'version-de-la-base',
        question: 'Un message parle d’une version de la base différente.',
        blocks: [
          {
            type: 'p',
            text: 'Stério refuse d’ouvrir des données créées par une autre version de sa base, ou un dossier dont il ne peut pas lire la version. Le message précise que rien n’a été modifié.',
          },
          {
            type: 'p',
            text: 'Ne supprimez pas le dossier des données. Notez le message, ouvrez les journaux, et écrivez à bonjour@sterio.cloud avec les informations pour le support.',
          },
        ],
      },
      {
        id: 'sauvegarde-en-echec',
        question: 'Le tableau de bord signale une sauvegarde en échec.',
        blocks: [
          { type: 'p', text: 'Le message est l’un de ceux-ci :' },
          {
            type: 'ul',
            items: [
              '« Le dossier de sauvegarde est introuvable. »',
              '« L’accès au dossier de sauvegarde est refusé. »',
              '« Le disque est plein : la sauvegarde n’a pas pu être écrite. »',
              '« La sauvegarde produite est illisible et n’a pas été conservée. »',
              '« Une restauration est en cours. La sauvegarde reprendra ensuite. »',
              '« La sauvegarde automatique a échoué. »',
            ],
          },
          {
            type: 'p',
            text: 'Les données déjà dans Stério ne sont pas effacées par cet échec. Ouvrez Paramètres, « Sauvegardes automatiques », corrigez le dossier ou libérez de la place, puis « Sauvegarder maintenant ».',
          },
          {
            type: 'p',
            text: 'Si les sauvegardes automatiques sont activées, qu’il n’y a pas déjà un échec, et qu’aucune sauvegarde n’a réussi depuis plus de 7 jours, le message est : « Aucune sauvegarde n’a réussi depuis plus de 7 jours. Vérifiez le dossier dans Paramètres. »',
          },
        ],
      },
      {
        id: 'seconde-fenetre',
        question: 'Une seconde fenêtre ne s’ouvre pas quand je relance Stério.',
        blocks: [
          {
            type: 'p',
            text: 'C’est voulu. Une seule fenêtre tourne à la fois. Relancer Stério ramène la fenêtre déjà ouverte au premier plan. Si elle était réduite, elle est rétablie.',
          },
        ],
      },
      {
        id: 'bandeau-version',
        question: 'Le bandeau « Version … disponible » apparaît sur Mac.',
        blocks: [
          {
            type: 'p',
            text: 'Une version plus récente est publiée. « Télécharger » ouvre la page d’installation. Remplacez l’application comme indiqué dans « Comment mettre Stério à jour sur Mac ». Les données ne sont pas dans le fichier téléchargé.',
          },
          { type: 'p', text: 'Le bandeau n’existe pas sur Windows.' },
        ],
      },
    ],
  },
  {
    id: 'glossaire',
    title: 'Glossaire',
    glossary: [
      {
        term: 'DLU',
        text: 'Date limite d’utilisation. Dans le catalogue, c’est un nombre de jours. Sur l’étiquette, c’est la date figée au cycle.',
      },
      { term: 'Charge', text: 'Dispositifs et quantités passés dans le même cycle.' },
      {
        term: 'Cycle',
        text: 'Passage en autoclave, avec un numéro propre à chaque stérilisateur.',
      },
      {
        term: 'Cycle de test',
        text: 'Cycle sans dispositif, pour un test Bowie-Dick ou Hélix. Statut Test. Une étiquette sans code à scanner. La photo se joint au cycle.',
      },
      {
        term: 'Cycle non conforme',
        text: 'Cycle enregistré avec un motif, sans étiquette et sans identifiant. La charge est conservée.',
      },
      {
        term: 'Compteur du stérilisateur',
        text: '« Numéro du cycle actuel » : dernier numéro connu pour cette machine. Il avance à chaque cycle enregistré. Il ne recule pas tout seul.',
      },
      {
        term: 'Identifiant unique',
        text: 'Texte AAAAMMJJ-SXX-CCC-NN imprimé sous le code et encodé dans le symbole.',
      },
      {
        term: 'Étiquette',
        text: 'Une page du PDF, aux dimensions des Paramètres, pour un exemplaire. Pour un cycle de test, une seule étiquette de texte.',
      },
      {
        term: 'Douchette',
        text: 'Lecteur qui agit comme un clavier et inscrit l’identifiant dans le logiciel patient.',
      },
      {
        term: 'Test Bowie-Dick',
        text: 'Contrôle, chambre vide, que l’air est extrait et que la vapeur pénètre dans une charge poreuse.',
      },
      {
        term: 'Test Hélix',
        text: 'Contrôle que la vapeur atteint le fond d’un tube fin et long qui imite un instrument creux.',
      },
      {
        term: 'Test Prion',
        text: 'Plateau de stérilisation à la vapeur à 134 °C pendant 18 minutes, pour inactiver les prions.',
      },
      {
        term: 'Témoin de passage',
        text: 'Dans la checklist : « Le témoin « température » est correct (témoin de passage). »',
      },
      {
        term: 'Traçabilité ascendante',
        text: 'Du patient vers les instruments et leur cycle. Le lien patient est dans le logiciel patient.',
      },
      {
        term: 'Traçabilité descendante',
        text: 'Du cycle vers les patients. Stério fournit les identifiants ; le logiciel patient fournit les patients.',
      },
      {
        term: 'Dossier de traçabilité',
        text: 'PDF généré à la demande pour un patient, code DT-AAAAMMJJ-NNN, données figées.',
      },
      {
        term: 'Sauvegarde',
        text: 'Archive restaurable dans Stério (données et pièces jointes).',
      },
      {
        term: 'Export de l’historique',
        text: 'Archive lisible hors de Stério (PDF, pièces jointes, index.csv). Elle ne se restaure pas.',
      },
      { term: 'ARS', text: 'Agence régionale de santé.' },
    ],
  },
];

/** Texte du bloc contact, hors des questions. */
export const HELP_CONTACT = {
  id: 'contact',
  title: 'Besoin d’aide ?',
  lead: 'Une question reste sans réponse : écrivez à bonjour@sterio.cloud.',
  copyAddress: 'Copier l’adresse',
  write: 'Écrire un message',
  copySupport: 'Copier les informations pour le support',
  addressCopied: 'Adresse copiée.',
  supportCopied: 'Informations copiées.',
  copyFailed: 'La copie a échoué.',
  hint: 'Rien n’est envoyé. Le lien ouvre votre logiciel de messagerie. Joignez les informations copiées et, si besoin, les journaux : menu Aide, « Ouvrir les journaux ».',
} as const;
