/**
 * Tests — paramètres d’étiquette et préférences UI (jalon M6 + évolution post-M6).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_UI_PREFERENCES,
  LABEL_CODE_TYPES,
  LABEL_DEFAULT_CODE_TYPE,
  LABEL_DEFAULT_HEIGHT_MM,
  LABEL_DEFAULT_WIDTH_MM,
  LABEL_MAX_LONG_SIDE_MM,
  LABEL_MAX_SHORT_SIDE_MM,
  LABEL_MIN_LONG_SIDE_MM,
  LABEL_MIN_SHORT_SIDE_MM,
  LABEL_SIDE_ABSOLUTE_MAX_MM,
  LABEL_SIDE_ABSOLUTE_MIN_MM,
  type LabelCodeType,
} from '@sterio/shared';

import { createTestDb } from '../db/test-db.js';
import { AppError } from '../errors.js';
import {
  getAppSettings,
  getLabelDimensions,
  getUiPreferences,
  updateLabelDimensions,
  updateUiPreferences,
} from './settings.js';

/** Corps minimal valide pour les tests de dimensions (type QR par défaut). */
const defaultInput = {
  labelWidthMm: LABEL_DEFAULT_WIDTH_MM,
  labelHeightMm: LABEL_DEFAULT_HEIGHT_MM,
  labelCodeType: 'qr' as const,
};

describe('settings — dimensions d’étiquette', () => {
  it('retourne les dimensions et le type de code par défaut après seed', async () => {
    const { db, userId } = await createTestDb();
    const dims = await getLabelDimensions(db, userId);
    assert.equal(dims.labelWidthMm, LABEL_DEFAULT_WIDTH_MM);
    assert.equal(dims.labelHeightMm, LABEL_DEFAULT_HEIGHT_MM);
    assert.equal(dims.labelCodeType, LABEL_DEFAULT_CODE_TYPE);
  });

  it('met à jour les dimensions valides', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateLabelDimensions(db, userId, {
      labelWidthMm: 40,
      labelHeightMm: 60,
      labelCodeType: 'qr',
    });
    assert.deepEqual(updated, {
      labelWidthMm: 40,
      labelHeightMm: 60,
      labelCodeType: 'qr',
    });
    assert.deepEqual(await getLabelDimensions(db, userId), updated);
  });

  it('accepte les dimensions minimales 20×30', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateLabelDimensions(db, userId, {
      labelWidthMm: LABEL_MIN_SHORT_SIDE_MM,
      labelHeightMm: LABEL_MIN_LONG_SIDE_MM,
      labelCodeType: 'qr',
    });
    assert.equal(updated.labelWidthMm, LABEL_MIN_SHORT_SIDE_MM);
    assert.equal(updated.labelHeightMm, LABEL_MIN_LONG_SIDE_MM);
    assert.equal(updated.labelCodeType, 'qr');
  });

  it('accepte les dimensions minimales pivotées 30×20', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateLabelDimensions(db, userId, {
      labelWidthMm: LABEL_MIN_LONG_SIDE_MM,
      labelHeightMm: LABEL_MIN_SHORT_SIDE_MM,
      labelCodeType: 'qr',
    });
    assert.equal(updated.labelWidthMm, LABEL_MIN_LONG_SIDE_MM);
    assert.equal(updated.labelHeightMm, LABEL_MIN_SHORT_SIDE_MM);
  });

  it('accepte les dimensions maximales 100×150', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateLabelDimensions(db, userId, {
      labelWidthMm: LABEL_MAX_SHORT_SIDE_MM,
      labelHeightMm: LABEL_MAX_LONG_SIDE_MM,
      labelCodeType: 'qr',
    });
    assert.equal(updated.labelWidthMm, LABEL_MAX_SHORT_SIDE_MM);
    assert.equal(updated.labelHeightMm, LABEL_MAX_LONG_SIDE_MM);
    assert.equal(updated.labelCodeType, 'qr');
  });

  it('accepte les dimensions maximales pivotées 150×100', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateLabelDimensions(db, userId, {
      labelWidthMm: LABEL_MAX_LONG_SIDE_MM,
      labelHeightMm: LABEL_MAX_SHORT_SIDE_MM,
      labelCodeType: 'qr',
    });
    assert.equal(updated.labelWidthMm, LABEL_MAX_LONG_SIDE_MM);
    assert.equal(updated.labelHeightMm, LABEL_MAX_SHORT_SIDE_MM);
  });

  it('refuse un petit côté inférieur à 20 mm', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () =>
        updateLabelDimensions(db, userId, {
          labelWidthMm: LABEL_MIN_SHORT_SIDE_MM - 1,
          labelHeightMm: 57,
          labelCodeType: 'qr',
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /au moins 20/i);
        return true;
      },
    );
  });

  it('refuse un grand côté inférieur à 30 mm (ex. 25×25)', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () =>
        updateLabelDimensions(db, userId, {
          labelWidthMm: 25,
          labelHeightMm: 25,
          labelCodeType: 'qr',
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /grand côté/i);
        assert.match(err.message, /30/);
        return true;
      },
    );
  });

  it('refuse un petit côté supérieur à 100 mm (ex. 110×110)', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () =>
        updateLabelDimensions(db, userId, {
          labelWidthMm: LABEL_MAX_SHORT_SIDE_MM + 10,
          labelHeightMm: LABEL_MAX_SHORT_SIDE_MM + 10,
          labelCodeType: 'qr',
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /petit côté/i);
        assert.match(err.message, /100/);
        return true;
      },
    );
  });

  it('refuse un grand côté supérieur à 150 mm', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () =>
        updateLabelDimensions(db, userId, {
          labelWidthMm: 32,
          labelHeightMm: LABEL_MAX_LONG_SIDE_MM + 1,
          labelCodeType: 'qr',
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /150/);
        return true;
      },
    );
  });

  it('refuse une dimension hors bornes absolues d’un côté (151)', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () =>
        updateLabelDimensions(db, userId, {
          labelWidthMm: LABEL_SIDE_ABSOLUTE_MAX_MM + 1,
          labelHeightMm: 50,
          labelCodeType: 'qr',
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /largeur/i);
        assert.match(err.message, /150/);
        return true;
      },
    );
  });

  it('refuse une dimension sous la borne absolue (19)', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () =>
        updateLabelDimensions(db, userId, {
          labelWidthMm: 40,
          labelHeightMm: LABEL_SIDE_ABSOLUTE_MIN_MM - 1,
          labelCodeType: 'qr',
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /hauteur/i);
        assert.match(err.message, /20/);
        return true;
      },
    );
  });
});

describe('settings — type de code sur étiquette', () => {
  for (const codeType of LABEL_CODE_TYPES) {
    it(`accepte la mise à jour avec le type ${codeType}`, async () => {
      const { db, userId } = await createTestDb();
      const updated = await updateLabelDimensions(db, userId, {
        ...defaultInput,
        labelCodeType: codeType,
      });
      assert.equal(updated.labelCodeType, codeType);
      assert.equal(updated.labelWidthMm, defaultInput.labelWidthMm);
      assert.equal(updated.labelHeightMm, defaultInput.labelHeightMm);
      assert.equal((await getLabelDimensions(db, userId)).labelCodeType, codeType);
    });
  }

  it('refuse un type de code inconnu (ex. ean13)', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () =>
        updateLabelDimensions(db, userId, {
          ...defaultInput,
          labelCodeType: 'ean13' as LabelCodeType,
        }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, 'VALIDATION_ERROR');
        assert.match(err.message, /type de code/i);
        return true;
      },
    );
  });
});

describe('settings — préférences UI', () => {
  it('retourne les préférences par défaut après seed', async () => {
    const { db, userId } = await createTestDb();
    assert.deepEqual(await getUiPreferences(db, userId), DEFAULT_UI_PREFERENCES);
  });

  it('getAppSettings combine étiquettes et préférences', async () => {
    const { db, userId } = await createTestDb();
    const all = await getAppSettings(db, userId);
    assert.equal(all.labelWidthMm, LABEL_DEFAULT_WIDTH_MM);
    assert.equal(all.labelCodeType, LABEL_DEFAULT_CODE_TYPE);
    assert.equal(all.showArchivedDevices, false);
    assert.equal(all.lastNormalOperatorId, null);
  });

  it('met à jour partiellement les derniers IDs du wizard', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateUiPreferences(db, userId, {
      lastNormalOperatorId: 3,
      lastNormalSterilizerId: 1,
    });
    assert.equal(updated.lastNormalOperatorId, 3);
    assert.equal(updated.lastNormalSterilizerId, 1);
    assert.equal(updated.lastTestOperatorId, null);
    assert.equal(updated.showArchivedDevices, false);
  });

  it('mémoires normal et test sont indépendantes', async () => {
    const { db, userId } = await createTestDb();
    await updateUiPreferences(db, userId, {
      lastNormalOperatorId: 1,
      lastNormalSterilizerId: 2,
    });
    await updateUiPreferences(db, userId, {
      lastTestOperatorId: 9,
      lastTestSterilizerId: 8,
    });
    const prefs = await getUiPreferences(db, userId);
    assert.equal(prefs.lastNormalOperatorId, 1);
    assert.equal(prefs.lastNormalSterilizerId, 2);
    assert.equal(prefs.lastTestOperatorId, 9);
    assert.equal(prefs.lastTestSterilizerId, 8);
  });

  it('accepte null pour effacer une mémoire', async () => {
    const { db, userId } = await createTestDb();
    await updateUiPreferences(db, userId, { lastNormalOperatorId: 5 });
    const cleared = await updateUiPreferences(db, userId, { lastNormalOperatorId: null });
    assert.equal(cleared.lastNormalOperatorId, null);
  });

  it('persiste les cases Afficher les archivés', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateUiPreferences(db, userId, {
      showArchivedDevices: true,
      showArchivedOperators: true,
    });
    assert.equal(updated.showArchivedDevices, true);
    assert.equal(updated.showArchivedOperators, true);
    assert.equal(updated.showArchivedSterilizers, false);
  });

  it('PUT étiquettes ne réinitialise pas les préférences UI', async () => {
    const { db, userId } = await createTestDb();
    await updateUiPreferences(db, userId, {
      lastNormalOperatorId: 4,
      showArchivedSterilizers: true,
    });
    await updateLabelDimensions(db, userId, {
      labelWidthMm: 50,
      labelHeightMm: 80,
      labelCodeType: 'datamatrix',
    });
    const prefs = await getUiPreferences(db, userId);
    assert.equal(prefs.lastNormalOperatorId, 4);
    assert.equal(prefs.showArchivedSterilizers, true);
    assert.equal((await getLabelDimensions(db, userId)).labelWidthMm, 50);
  });

  it('refuse un ID non positif', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () => updateUiPreferences(db, userId, { lastTestSterilizerId: 0 }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        return true;
      },
    );
  });

  it('refuse un patch vide', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () => updateUiPreferences(db, userId, {}),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /aucune préférence/i);
        return true;
      },
    );
  });

  it('persiste l’ordre personnalisé des dispositifs', async () => {
    const { db, userId } = await createTestDb();
    const updated = await updateUiPreferences(db, userId, { deviceOrderIds: [3, 1, 2] });
    assert.deepEqual(updated.deviceOrderIds, [3, 1, 2]);
    assert.deepEqual((await getUiPreferences(db, userId)).deviceOrderIds, [3, 1, 2]);
  });

  it('accepte un ordre vide pour revenir au fallback alphabétique', async () => {
    const { db, userId } = await createTestDb();
    await updateUiPreferences(db, userId, { deviceOrderIds: [5, 4] });
    const cleared = await updateUiPreferences(db, userId, { deviceOrderIds: [] });
    assert.deepEqual(cleared.deviceOrderIds, []);
  });

  it('refuse les doublons dans deviceOrderIds', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () => updateUiPreferences(db, userId, { deviceOrderIds: [1, 2, 1] }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        assert.match(err.message, /doublons/i);
        return true;
      },
    );
  });

  it('refuse un id non positif dans deviceOrderIds', async () => {
    const { db, userId } = await createTestDb();
    await assert.rejects(
      () => updateUiPreferences(db, userId, { deviceOrderIds: [1, 0] }),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 400);
        return true;
      },
    );
  });
});
