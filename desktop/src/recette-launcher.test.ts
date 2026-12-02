/**
 * Le lanceur d’essai Windows fixe les dossiers de test avant d’ouvrir
 * l’application. Ce test lit les fichiers. Il ne lance rien.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const recetteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'recette');

function readRecette(name: string): string {
  return fs.readFileSync(path.join(recetteDir, name), 'utf8');
}

/** Valeur d’un `set "NOM=…"`, ou null si la ligne n’affecte pas ce nom. */
function assignmentValue(line: string, name: string): string | null {
  const match = line.trim().match(new RegExp(`^set\\s+"${name}=([^"]*)"\\s*$`, 'i'));
  return match?.[1] ?? null;
}

describe('lanceur d’essai Windows', () => {
  const source = readRecette('Tester-Sterio.cmd');
  const lines = source.split(/\r?\n/);

  it('reste en ASCII, sans variable de sonde', () => {
    assert.ok(
      [...source].every((char) => char.charCodeAt(0) < 128),
      'Le lanceur contient un caractère hors ASCII.',
    );
    assert.equal(source.includes('STERIO_BACKUP_PROBE'), false);
  });

  it('pose les deux dossiers Sterio-test avant d’ouvrir Sterio.exe', () => {
    let dataValue: string | null = null;
    let backupValue: string | null = null;
    let dataIndex = -1;
    let backupIndex = -1;
    lines.forEach((line, index) => {
      const data = assignmentValue(line, 'STERIO_DATA_DIR');
      if (data !== null && dataIndex < 0) {
        dataValue = data;
        dataIndex = index;
      }
      const backup = assignmentValue(line, 'STERIO_BACKUP_DIR');
      if (backup !== null && backupIndex < 0) {
        backupValue = backup;
        backupIndex = index;
      }
    });

    assert.equal(dataValue, '%USERPROFILE%\\Documents\\Sterio-test\\donnees');
    assert.equal(backupValue, '%USERPROFILE%\\Documents\\Sterio-test\\sauvegardes');
    assert.match(dataValue ?? '', /Sterio-test/);
    assert.match(backupValue ?? '', /Sterio-test/);

    const launchIndex = lines.findIndex((line) => line.trim() === 'start "" "%~dp0Sterio.exe"');
    assert.ok(launchIndex >= 0, 'La ligne qui ouvre Sterio.exe est absente.');
    assert.ok(launchIndex > dataIndex, 'Sterio.exe est ouvert avant STERIO_DATA_DIR.');
    assert.ok(launchIndex > backupIndex, 'Sterio.exe est ouvert avant STERIO_BACKUP_DIR.');
  });

  it('explique le lanceur et le dossier des vraies sauvegardes', () => {
    const readme = readRecette('LISEZ-MOI.txt');
    assert.equal(readme.includes('Tester-Sterio.cmd'), true);
    assert.equal(readme.includes('Documents\\Sterio\\Sauvegardes'), true);
  });
});
