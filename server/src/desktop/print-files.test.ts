/**
 * Écriture et nettoyage des PDF d’impression.
 *
 * Le dossier est réel : on vérifie ce qui reste sur le disque, pas seulement
 * la décision. Rien hors de `impressions/` ne doit disparaître.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  PRINT_FILE_MAX_AGE_MS,
  cleanupExpiredPrintFiles,
  isExpiredPrintPdf,
  writePrintFile,
} from './print-files.js';

const OLD_AGE_MS = PRINT_FILE_MAX_AGE_MS + 60 * 60 * 1000;
const RECENT_AGE_MS = 60 * 60 * 1000;

function makeDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sterio-impressions-'));
}

function removeDataDir(dataDir: string): void {
  fs.rmSync(dataDir, { recursive: true, force: true });
}

/** Pose un fichier et recule sa date de modification. */
function writeAged(filePath: string, ageMs: number, contents: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
  const when = new Date(Date.now() - ageMs);
  fs.utimesSync(filePath, when, when);
}

describe('règle d’âge d’un PDF d’impression', () => {
  it('n’accepte qu’un PDF d’un seul segment, strictement plus vieux que 24 heures', () => {
    assert.equal(isExpiredPrintPdf('etiquettes.pdf', PRINT_FILE_MAX_AGE_MS + 1), true);
    assert.equal(isExpiredPrintPdf('ETIQUETTES.PDF', PRINT_FILE_MAX_AGE_MS + 1), true);
    assert.equal(isExpiredPrintPdf('etiquettes.pdf', PRINT_FILE_MAX_AGE_MS), false);
    assert.equal(isExpiredPrintPdf('etiquettes.pdf', 0), false);
    assert.equal(isExpiredPrintPdf('ancien.txt', PRINT_FILE_MAX_AGE_MS + 1), false);
    assert.equal(isExpiredPrintPdf('..', PRINT_FILE_MAX_AGE_MS + 1), false);
    assert.equal(isExpiredPrintPdf('../dehors.pdf', PRINT_FILE_MAX_AGE_MS + 1), false);
    assert.equal(isExpiredPrintPdf('sous/vieux.pdf', PRINT_FILE_MAX_AGE_MS + 1), false);
    assert.equal(isExpiredPrintPdf('sous\\vieux.pdf', PRINT_FILE_MAX_AGE_MS + 1), false);
    assert.equal(isExpiredPrintPdf('foo..pdf', PRINT_FILE_MAX_AGE_MS + 1), false);
  });
});

describe('nettoyage des impressions', () => {
  it('ne retire que les PDF de plus de 24 heures directement dans impressions/', () => {
    const dataDir = makeDataDir();
    try {
      const impressions = path.join(dataDir, 'impressions');
      const expired = path.join(impressions, 'vieux.pdf');
      const expiredUpper = path.join(impressions, 'ANCIEN.PDF');
      const recent = path.join(impressions, 'recent.pdf');
      const text = path.join(impressions, 'ancien.txt');
      const nested = path.join(impressions, 'archives', 'vieux.pdf');
      const beside = path.join(dataDir, 'vieux.pdf');
      const asDirectory = path.join(impressions, 'dossier.pdf');
      const insideDirectory = path.join(asDirectory, 'secret.txt');

      writeAged(expired, OLD_AGE_MS, '%PDF-vieux');
      writeAged(expiredUpper, OLD_AGE_MS, '%PDF-ancien');
      writeAged(recent, RECENT_AGE_MS, '%PDF-recent');
      writeAged(text, OLD_AGE_MS, 'pas un pdf');
      writeAged(nested, OLD_AGE_MS, '%PDF-sous-dossier');
      writeAged(beside, OLD_AGE_MS, '%PDF-a-cote');
      fs.mkdirSync(asDirectory);
      fs.writeFileSync(insideDirectory, 'gardé');
      const oldDate = new Date(Date.now() - OLD_AGE_MS);
      fs.utimesSync(asDirectory, oldDate, oldDate);

      const outside = path.join(dataDir, 'hors.pdf');
      fs.writeFileSync(outside, '%PDF-cible');
      const link = path.join(impressions, 'lien.pdf');
      fs.symlinkSync(outside, link);
      fs.utimesSync(link, oldDate, oldDate);

      cleanupExpiredPrintFiles(dataDir);

      assert.equal(fs.existsSync(expired), false);
      assert.equal(fs.existsSync(expiredUpper), false);
      assert.equal(fs.readFileSync(recent, 'utf8'), '%PDF-recent');
      assert.equal(fs.readFileSync(text, 'utf8'), 'pas un pdf');
      assert.equal(fs.readFileSync(nested, 'utf8'), '%PDF-sous-dossier');
      assert.equal(fs.readFileSync(beside, 'utf8'), '%PDF-a-cote');
      assert.equal(fs.statSync(asDirectory).isDirectory(), true);
      assert.equal(fs.readFileSync(insideDirectory, 'utf8'), 'gardé');
      assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
      assert.equal(fs.readFileSync(outside, 'utf8'), '%PDF-cible');
    } finally {
      removeDataDir(dataDir);
    }
  });

  it('ignore un dossier d’impressions absent sans le créer', () => {
    const dataDir = makeDataDir();
    try {
      const missingParent = path.join(dataDir, 'pas-encore');
      cleanupExpiredPrintFiles(dataDir);
      cleanupExpiredPrintFiles(missingParent);
      assert.equal(fs.existsSync(path.join(dataDir, 'impressions')), false);
      assert.equal(fs.existsSync(missingParent), false);
    } finally {
      removeDataDir(dataDir);
    }
  });
});

describe('écriture d’un PDF d’impression', () => {
  it('écrit les octets sous impressions/ et ne remplace pas un fichier déjà présent', () => {
    const dataDir = makeDataDir();
    try {
      const firstBytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
      const secondBytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x32]);
      const first = writePrintFile(dataDir, 'etiquettes-cycle-1.pdf', firstBytes);
      const second = writePrintFile(dataDir, 'etiquettes-cycle-1.pdf', secondBytes);
      const root = path.resolve(dataDir, 'impressions');

      assert.equal(path.isAbsolute(first), true);
      assert.equal(path.dirname(first), root);
      assert.equal(path.basename(first), 'etiquettes-cycle-1.pdf');
      assert.deepEqual(Uint8Array.from(fs.readFileSync(first)), firstBytes);

      assert.notEqual(second, first);
      assert.equal(path.dirname(second), root);
      assert.equal(path.relative(root, second).includes('..'), false);
      assert.deepEqual(Uint8Array.from(fs.readFileSync(first)), firstBytes);
      assert.deepEqual(Uint8Array.from(fs.readFileSync(second)), secondBytes);
      assert.equal(fs.readdirSync(root).length, 2);
    } finally {
      removeDataDir(dataDir);
    }
  });

  it('refuse un nom avec séparateur ou qui n’est pas un PDF', () => {
    const dataDir = makeDataDir();
    try {
      const bytes = Uint8Array.from([0x25, 0x50, 0x44, 0x46]);
      for (const filename of ['sous/etiquettes.pdf', 'sous\\etiquettes.pdf', '../dehors.pdf', 'notes.txt', '..']) {
        assert.throws(() => writePrintFile(dataDir, filename, bytes), /PDF/);
      }
      assert.equal(fs.existsSync(path.join(dataDir, 'impressions')), false);
      assert.equal(fs.existsSync(path.join(dataDir, 'dehors.pdf')), false);
      assert.equal(fs.existsSync(path.join(dataDir, 'notes.txt')), false);
    } finally {
      removeDataDir(dataDir);
    }
  });
});
