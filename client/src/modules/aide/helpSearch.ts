/**
 * Recherche de la page Aide.
 *
 * Insensible à la casse et aux accents. Rien n’est mémorisé : le filtre
 * ne vit que le temps de la frappe.
 */

import {
  DLU_GUIDE_BAREME,
  DLU_GUIDE_INTRO,
  DLU_GUIDE_POINTS_GATE,
  DLU_GUIDE_SECTIONS,
} from '../dispositifs/dluCalculationGuide';
import {
  HELP_CONTACT,
  HELP_SECTIONS,
  type HelpBlock,
  type HelpEntry,
  type HelpSection,
} from './helpContent';

/** Minuscules, sans signes diacritiques. */
export function foldForSearch(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Vrai si `query` est vide ou si `text` le contient, accents ignorés. */
export function textMatchesQuery(text: string, query: string): boolean {
  const needle = foldForSearch(query.trim());
  if (needle === '') {
    return true;
  }
  return foldForSearch(text).includes(needle);
}

/** Texte cherchable d’un bloc, y compris le barème de DLU. */
export function blockSearchText(block: HelpBlock): string {
  if (block.type === 'p') {
    return block.text;
  }
  if (block.type === 'ul') {
    return block.items.join('\n');
  }
  return dluSearchText();
}

/** Tout le texte du guide de DLU, tel qu’il est affiché. */
export function dluSearchText(): string {
  const lines = [DLU_GUIDE_INTRO, 'A — Mode de calcul', DLU_GUIDE_POINTS_GATE, 'B — Barème'];
  for (const section of DLU_GUIDE_SECTIONS) {
    lines.push(section.title);
    if (section.note) {
      lines.push(section.note);
    }
    for (const option of section.options) {
      lines.push(option.label, String(option.points));
    }
  }
  for (const row of DLU_GUIDE_BAREME) {
    lines.push(row.pointsRange, row.duration);
  }
  return lines.join('\n');
}

function entrySearchText(entry: HelpEntry): string {
  return [entry.question, ...entry.blocks.map(blockSearchText)].join('\n');
}

/** Questions, étapes ou définitions qui restent visibles pour cette frappe. */
export function filterHelp(query: string): HelpSection[] {
  const needle = query.trim();
  if (needle === '') {
    return HELP_SECTIONS;
  }
  const visible: HelpSection[] = [];
  for (const section of HELP_SECTIONS) {
    const titleHit = textMatchesQuery(section.title, needle);
    const introHit = section.intro ? textMatchesQuery(section.intro, needle) : false;
    const steps = section.steps?.filter((step) => titleHit || textMatchesQuery(step, needle));
    const bullets = section.bullets?.filter((item) => titleHit || textMatchesQuery(item, needle));
    const entries = section.entries?.filter(
      (entry) => titleHit || textMatchesQuery(entrySearchText(entry), needle),
    );
    const glossary = section.glossary?.filter(
      (item) => titleHit || textMatchesQuery(`${item.term} ${item.text}`, needle),
    );
    const kept =
      (steps?.length ?? 0) > 0 ||
      (bullets?.length ?? 0) > 0 ||
      (entries?.length ?? 0) > 0 ||
      (glossary?.length ?? 0) > 0 ||
      introHit;
    if (!kept && !titleHit) {
      continue;
    }
    visible.push({
      ...section,
      intro: section.intro && (titleHit || introHit || (bullets?.length ?? 0) > 0) ? section.intro : undefined,
      steps: steps?.length ? steps : undefined,
      bullets: bullets?.length ? bullets : undefined,
      entries: entries?.length ? entries : undefined,
      glossary: glossary?.length ? glossary : undefined,
    });
  }
  return visible;
}

/** Le bloc contact reste affiché si la recherche le concerne, ou s’il n’y a pas de recherche. */
export function contactMatches(query: string): boolean {
  const blob = [
    HELP_CONTACT.title,
    HELP_CONTACT.lead,
    HELP_CONTACT.copyAddress,
    HELP_CONTACT.write,
    HELP_CONTACT.copySupport,
    HELP_CONTACT.hint,
    'bonjour@sterio.cloud',
  ].join('\n');
  return textMatchesQuery(blob, query);
}
