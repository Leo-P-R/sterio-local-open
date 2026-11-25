/**
 * Guide de calcul de la DLU (Date Limite d’Utilisation).
 *
 * Contenu extrait fidèlement du barème ADF (Association Dentaire Française) —
 * Grille technique d’évaluation des cabinets dentaires pour la prévention
 * des infections associées aux soins. Affiché en lecture seule dans l’aide
 * du formulaire Dispositif ; ne calcule rien automatiquement.
 */

/** Une ligne option / points du mode de calcul. */
export interface DluGuideOption {
  label: string;
  points: number;
}

/** Une section numérotée du mode de calcul (emballage, stockage, etc.). */
export interface DluGuideSection {
  title: string;
  options: DluGuideOption[];
  /** Note affichée sous le tableau de la section, si présente. */
  note?: string;
}

/** Un palier du barème points → durée de péremption. */
export interface DluGuideBaremeRow {
  pointsRange: string;
  duration: string;
}

/**
 * Phrase d’en-tête du popup d’aide : pratique usuelle + référence ADF.
 */
export const DLU_GUIDE_INTRO =
  "Une durée de 2-3 mois est admise pour un emballage simple stocké dans un endroit propre et sec. Le barème suivant est recommandé par l'Association Dentaire Française dans la Grille technique d'évaluation des cabinet dentaires pour la prévention des infections associées aux soins.";

/**
 * Condition d’accès aux §4 et §5 : ne s’applique qu’au-delà de 50 points
 * obtenus dans les paragraphes précédents.
 */
export const DLU_GUIDE_POINTS_GATE =
  'Les paragraphes suivants ne sont applicables que si l’on a obtenu plus de 50 points dans les paragraphes précédents.';

/** A — Mode de calcul (sections 1 à 5, libellés et points inchangés). */
export const DLU_GUIDE_SECTIONS: DluGuideSection[] = [
  {
    title: '1. Emballage primaire (unique ou premier emballage)',
    options: [
      { label: 'Papier crêpé (première épaisseur)', points: 20 },
      { label: 'Feuille non-tissée', points: 40 },
      { label: 'Sachet papier / papier', points: 40 },
      { label: 'Sachet papier / plastique', points: 80 },
      { label: 'Blister fermeture papier', points: 80 },
      { label: 'Blister fermeture Tyvek®', points: 100 },
      { label: 'Conteneur avec filtre ou soupape', points: 100 },
      { label: 'Conteneur + Emballage interne non tissé', points: 210 },
    ],
  },
  {
    title: '2. Deuxième emballage primaire (deuxième épaisseur)',
    options: [
      { label: 'Papier crêpé (deuxième épaisseur)', points: 60 },
      { label: 'Feuille non-tissée', points: 80 },
      { label: 'Sachet papier / papier', points: 80 },
      { label: 'Sachet papier / plastique', points: 100 },
      { label: 'Blister fermeture papier', points: 100 },
      { label: 'Blister fermeture Tyvek®', points: 120 },
      { label: 'Conteneur avec filtre ou soupape', points: 250 },
    ],
    note: 'Ce nombre de points ne s’applique pas si le premier emballage doit être présenté stérilement.',
  },
  {
    title: '3. Emballage de transport (transport, stockage)',
    options: [
      { label: 'Sac en polyéthylène hermétiquement clos', points: 400 },
      { label: 'Boucliers de protection (conteneurs)', points: 250 },
      { label: 'Emballage de protection clos (bac, carton)', points: 250 },
    ],
  },
  {
    title: '4. Moyens de stockage',
    options: [
      { label: 'Chariot de soins', points: 0 },
      { label: 'Etagère ou rayon ouvert', points: 0 },
      { label: 'Armoire fermée (régulièrement entretenue)', points: 100 },
    ],
  },
  {
    title: '5. Lieu de stockage',
    options: [
      { label: 'Couloir ou chambre de patient', points: 0 },
      { label: 'Salle de soins', points: 50 },
      { label: 'Magasin de matériel', points: 75 },
      { label: 'Magasin de matériel stérile', points: 250 },
      { label: 'Zone dite stérile (bloc opératoire)', points: 300 },
    ],
  },
];

/**
 * Index de la première section soumise à la condition « > 50 points »
 * (§4 Moyens de stockage).
 */
export const DLU_GUIDE_GATE_BEFORE_SECTION_INDEX = 3;

/** B — Barème : total de points → durée de péremption. */
export const DLU_GUIDE_BAREME: DluGuideBaremeRow[] = [
  { pointsRange: '1 – 25', duration: '24 h' },
  { pointsRange: '26 – 50', duration: '1 semaine' },
  { pointsRange: '51 – 100', duration: '1 mois' },
  { pointsRange: '101 – 200', duration: '2 mois' },
  { pointsRange: '201 – 300', duration: '3 mois' },
  { pointsRange: '301 – 400', duration: '6 mois' },
  { pointsRange: '401 – 600', duration: '1 an' },
  { pointsRange: '601 – 750', duration: '2 ans' },
  { pointsRange: '751 et plus', duration: '5 ans' },
];
