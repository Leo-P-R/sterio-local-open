/**
 * Mois calendaire des statistiques : bornes `YYYY-MM-DD` et libellé français.
 *
 * Le libellé se déduit de la chaîne `YYYY-MM`, pas d’une date construite.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatCalendarMonthFr } from '@sterio/shared';

import { currentMonthDateBounds } from './cycles-list.js';

/** Noms attendus, index 0 = janvier. */
const MONTH_NAMES_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const;

describe('mois calendaire', () => {
  it('borne chaque mois de 2024 et le nomme en français sans année', () => {
    for (let month = 1; month <= 12; month += 1) {
      const mm = String(month).padStart(2, '0');
      const bounds = currentMonthDateBounds(`2024-${mm}-15`);
      assert.equal(bounds.dateFrom.startsWith(`2024-${mm}`), true);
      assert.equal(
        formatCalendarMonthFr(bounds.dateFrom.slice(0, 7)),
        MONTH_NAMES_FR[month - 1],
      );
    }
  });

  it('connaît le 29 février 2024 et le dernier jour d’août', () => {
    const february = currentMonthDateBounds('2024-02-15');
    assert.equal(february.dateFrom, '2024-02-01');
    assert.equal(february.dateTo, '2024-02-29');
    assert.equal(formatCalendarMonthFr('2024-02'), 'février');

    const august = currentMonthDateBounds('2024-08-15');
    assert.equal(august.dateFrom, '2024-08-01');
    assert.equal(august.dateTo, '2024-08-31');
    assert.equal(formatCalendarMonthFr('2024-08'), 'août');
  });

  it('accepte novembre 2026 et refuse un mois ou un format invalide', () => {
    assert.equal(formatCalendarMonthFr('2026-11'), 'novembre');
    assert.equal(formatCalendarMonthFr('2026-13'), null);
    assert.equal(formatCalendarMonthFr('2026-1'), null);
  });
});
