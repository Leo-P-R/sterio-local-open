/**
 * Filtre de l’aide et texte copié pour le support.
 *
 * Pas de navigateur : on vérifie la casse, les accents, l’absence de
 * résultat, et les phrases validées pour l’écran.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { HELP_SECTIONS } from './helpContent.ts';
import { contactMatches, filterHelp, textMatchesQuery } from './helpSearch.ts';
import { formatSupportReport } from './supportReport.ts';

describe('recherche de l’aide', () => {
  it('ignore la casse et les accents', () => {
    assert.equal(textMatchesQuery('Stérilisateur', 'sterilisateur'), true);
    assert.equal(textMatchesQuery('Stérilisateur', 'STÉRILISATEUR'), true);
    const found = filterHelp('STERILISATEUR');
    const questions = found.flatMap((section) => section.entries?.map((entry) => entry.question) ?? []);
    assert.ok(questions.some((question) => question.includes('numéro de cycle')));
    assert.equal(
      questions.some((question) => question.includes('douchette')),
      false,
    );
  });

  it('annonce qu’aucun résultat ne correspond', () => {
    assert.deepEqual(filterHelp('zzaucunresultat'), []);
    assert.equal(contactMatches('zzaucunresultat'), false);
  });

  it('retrouve le barème de DLU', () => {
    const found = filterHelp('Tyvek');
    const questions = found.flatMap((section) => section.entries?.map((entry) => entry.id) ?? []);
    assert.deepEqual(questions, ['calculer-la-dlu']);
  });

  it('garde les phrases validées et retire les questions écartées', () => {
    const questions = HELP_SECTIONS.flatMap(
      (section) => section.entries?.map((entry) => entry.question) ?? [],
    );
    assert.equal(
      questions.includes('Que faire si un cycle se révèle non conforme après coup ?'),
      false,
    );
    assert.equal(questions.includes('Comment enregistrer les tests (Bowie-Dick, Hélix) ?'), false);
    assert.equal(questions.includes('Quelle différence entre « Imprimer » et « Enregistrer » ?'), false);
    assert.equal(
      questions.includes('Je viens du Stério en ligne : comment récupérer mes données ?'),
      false,
    );
    const dossier = HELP_SECTIONS.flatMap((section) => section.entries ?? []).find(
      (entry) => entry.id === 'quand-creer-un-dossier',
    );
    assert.equal(
      dossier?.blocks[0]?.type === 'p' ? dossier.blocks[0].text : '',
      'Le dossier de traçabilité regroupe tous les dispositifs stérilisés que vous avez utilisés pour un patient. D’abord, retrouvez dans votre logiciel métier le dossier du patient. Ensuite, reportez les codes que vous avez saisis dans son dossier (les codes scannés avec votre douchette) dans Stério, sur l’outil de création de dossier de traçabilité. Ajoutez le nom du patient, le prénom, et sa date de naissance. Enfin, Stério va générer un dossier de traçabilité complet utilisable en cas de demande ou de contrôle.',
    );
  });
});

describe('informations pour le support', () => {
  it('décrit la version, le système et le dernier résultat', () => {
    const text = formatSupportReport({
      appVersion: '1.0.0',
      platformLabel: 'Linux',
      dataDir: '/tmp/sterio-data',
      lastSuccessAt: '2026-11-22T08:07:00.000Z',
      lastResult: 'failed',
      lastErrorMessage: 'Le disque est plein : la sauvegarde n’a pas pu être écrite.',
    });
    assert.match(text, /^Stério\n/);
    assert.match(text, /Version : 1\.0\.0/);
    assert.match(text, /Système : Linux/);
    assert.match(text, /Dossier des données : \/tmp\/sterio-data/);
    assert.match(text, /Dernier résultat : Le disque est plein/);
    assert.doesNotMatch(text, /mailto:/);
  });

  it('dit qu’aucune sauvegarde n’a encore réussi', () => {
    const text = formatSupportReport({
      appVersion: '1.0.0',
      platformLabel: 'macOS',
      dataDir: '',
      lastSuccessAt: null,
      lastResult: null,
      lastErrorMessage: null,
    });
    assert.match(text, /« aucune »/);
    assert.match(text, /« aucune tentative »/);
    assert.match(text, /Dossier des données : —/);
  });
});
