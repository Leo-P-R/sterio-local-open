/**
 * Génération du PDF rapport A4 d’un cycle (PRD §8.1).
 *
 * Disponible pour tous les statuts (conforme, non conforme, test).
 * Pour un cycle de test : pas de section « Checklist de conformité »
 * (évite le libellé trompeur « Non validé ») — le reste du rapport est inchangé.
 * Les pièces jointes sont listées par leur nom de fichier d’origine.
 * Pagination : les identifiants longs sont répartis sur plusieurs pages
 * avec répétition des en-têtes de tableau.
 * Branding Stério : bande émeraude, logo + titre en première page,
 * mention de fiabilité en pied de première page (voir `branding.ts`).
 */

import { PDFDocument, type PDFPage, type PDFFont } from 'pdf-lib';
import { CONFORMITY_CHECKLIST_POINTS, type Cycle } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import { getCycleById } from '../services/cycles.js';
import { listAttachmentFilenames } from '../services/attachments.js';
import {
  A4_HEIGHT,
  A4_WIDTH,
  ACCENT,
  drawBrandFooter,
  drawBrandedTitleHeader,
  embedSterioLogo,
  INK,
  LINE,
  MUTED,
  PAGE_MARGIN as MARGIN,
  startContinuationPage,
} from './branding.js';
import { embedPdfFonts, type EmbeddedPdfFonts } from './fonts.js';
import { formatDateFrPdf, truncateToWidth, wrapTextToLines } from './units.js';

const ID_FONT_SIZE = 8;
const ID_LINE_GAP = 2;
const ROW_FONT_SIZE = 9;

/** Colonnes du tableau dispositifs. */
const COLS = {
  name: MARGIN,
  category: MARGIN + 130,
  qty: MARGIN + 250,
  dlu: MARGIN + 290,
  ids: MARGIN + 370,
} as const;

/** Libellé français du statut pour le rapport. */
function statusLabelFr(status: Cycle['status']): string {
  switch (status) {
    case 'conforme':
      return 'Conforme';
    case 'non_conforme':
      return 'Non conforme';
    case 'test':
      return 'Test';
  }
}

/** Dessine une ligne horizontale fine. */
function drawHLine(page: PDFPage, y: number, x0: number, x1: number): void {
  page.drawLine({
    start: { x: x0, y },
    end: { x: x1, y },
    thickness: 0.6,
    color: LINE,
  });
}

/**
 * Dessine du texte avec retour à la ligne simple selon la largeur max.
 * Retourne le Y bas après le dernier fragment.
 */
function drawWrappedText(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  maxWidth: number,
  lineGap = 3,
  color = INK,
): number {
  const lines = wrapTextToLines(text, font, size, maxWidth);
  let cursorY = y;
  for (const line of lines) {
    page.drawText(line, { x, y: cursorY, size, font, color });
    cursorY -= size + lineGap;
  }
  return cursorY;
}

/** Dessine les en-têtes de colonnes du tableau des dispositifs. */
function drawTableColumnHeaders(
  page: PDFPage,
  fonts: EmbeddedPdfFonts,
  y: number,
): number {
  page.drawText('Nom', { x: COLS.name, y, size: 9, font: fonts.bold, color: MUTED });
  page.drawText('Catégorie', {
    x: COLS.category,
    y,
    size: 9,
    font: fonts.bold,
    color: MUTED,
  });
  page.drawText('Qté', { x: COLS.qty, y, size: 9, font: fonts.bold, color: MUTED });
  page.drawText('DLU', { x: COLS.dlu, y, size: 9, font: fonts.bold, color: MUTED });
  page.drawText('Identifiants', {
    x: COLS.ids,
    y,
    size: 9,
    font: fonts.bold,
    color: MUTED,
  });
  y -= 6;
  drawHLine(page, y, MARGIN, A4_WIDTH - MARGIN);
  return y - 14;
}

/**
 * Génère le rapport PDF A4 d’un cycle.
 */
export async function generateReportPdf(
  db: SterioDb,
  userId: number,
  cycleId: number,
): Promise<{ bytes: Uint8Array; filename: string }> {
  const cycle = await getCycleById(db, userId, cycleId);
  const attachmentNames = await listAttachmentFilenames(db, userId, cycleId);

  const doc = await PDFDocument.create();
  const fonts = await embedPdfFonts(doc);
  const logo = await embedSterioLogo(doc);
  let page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const contentWidth = A4_WIDTH - MARGIN * 2;
  // En-tête brandé (bande + logo + titre) — première page uniquement.
  let y = drawBrandedTitleHeader(
    page,
    fonts,
    logo,
    'Rapport de cycle de stérilisation',
    18,
  );
  // Mention Stério en pied de première page uniquement.
  drawBrandFooter(page, fonts.regular);

  /** Ouvre une nouvelle page si l’espace restant est insuffisant. */
  const ensureSpace = (needed: number): void => {
    if (y - needed < MARGIN) {
      const next = startContinuationPage(doc);
      page = next.page;
      y = next.y;
    }
  };

  /**
   * Nouvelle page de suite du tableau : répète le titre section + en-têtes.
   */
  const startTableContinuationPage = (): void => {
    const next = startContinuationPage(doc);
    page = next.page;
    y = next.y;
    page.drawText('Dispositifs de la charge (suite)', {
      x: MARGIN,
      y,
      size: 12,
      font: fonts.bold,
      color: INK,
    });
    y -= 18;
    y = drawTableColumnHeaders(page, fonts, y);
  };

  page.drawText(`Date : ${formatDateFrPdf(cycle.cycleDate)}`, {
    x: MARGIN,
    y,
    size: 11,
    font: fonts.regular,
    color: INK,
  });
  page.drawText(`Statut : ${statusLabelFr(cycle.status)}`, {
    x: MARGIN + contentWidth / 2,
    y,
    size: 11,
    font: fonts.bold,
    color: INK,
  });
  y -= 16;
  drawHLine(page, y, MARGIN, A4_WIDTH - MARGIN);
  y -= 22;

  // --- Informations du cycle ---
  page.drawText('Informations du cycle', {
    x: MARGIN,
    y,
    size: 13,
    font: fonts.bold,
    color: ACCENT,
  });
  y -= 18;

  const infoLines: [string, string][] = [
    ['Identifiant du cycle', String(cycle.id)],
    ['Stérilisateur', `${cycle.sterilizerName} (${cycle.sterilizerShortCode})`],
    ['N° de cycle', String(cycle.cycleNumber)],
    ['Opérateur', cycle.operatorName],
  ];

  for (const [label, value] of infoLines) {
    ensureSpace(16);
    page.drawText(`${label} :`, {
      x: MARGIN,
      y,
      size: 10,
      font: fonts.regular,
      color: MUTED,
    });
    page.drawText(value, {
      x: MARGIN + 150,
      y,
      size: 10,
      font: fonts.bold,
      color: INK,
    });
    y -= 15;
  }

  // --- Checklist des 5 points (absente pour les cycles de test) ---
  // Un cycle de test n’évalue pas la conformité : on omet toute la section
  // pour éviter l’affichage trompeur « Non validé » (aligné sur la fiche UI).
  if (cycle.status !== 'test') {
    y -= 8;
    drawHLine(page, y, MARGIN, A4_WIDTH - MARGIN);
    y -= 22;

    ensureSpace(40);
    page.drawText('Checklist de conformité', {
      x: MARGIN,
      y,
      size: 13,
      font: fonts.bold,
      color: ACCENT,
    });
    y -= 18;

    const checklistState = cycle.checklistValidated ? 'Validé' : 'Non validé';
    const stateWidth = fonts.bold.widthOfTextAtSize(checklistState, 9.5);
    for (let i = 0; i < CONFORMITY_CHECKLIST_POINTS.length; i += 1) {
      ensureSpace(36);
      const point = CONFORMITY_CHECKLIST_POINTS[i]!;
      const pointText = `${i + 1}. ${point}`;
      const firstLineY = y;
      page.drawText(checklistState, {
        x: A4_WIDTH - MARGIN - stateWidth,
        y: firstLineY,
        size: 9.5,
        font: fonts.bold,
        color: INK,
      });
      y = drawWrappedText(
        page,
        pointText,
        MARGIN,
        y,
        fonts.regular,
        9.5,
        contentWidth - stateWidth - 12,
      );
      y -= 4;
    }

    if (cycle.status === 'non_conforme' && cycle.nonconformityReason) {
      ensureSpace(40);
      y -= 4;
      page.drawText('Motif de non-conformité :', {
        x: MARGIN,
        y,
        size: 10,
        font: fonts.bold,
        color: INK,
      });
      y -= 14;
      y = drawWrappedText(
        page,
        cycle.nonconformityReason,
        MARGIN,
        y,
        fonts.regular,
        10,
        contentWidth,
      );
    }
  }

  y -= 8;
  drawHLine(page, y, MARGIN, A4_WIDTH - MARGIN);
  y -= 22;

  // --- Tableau des dispositifs ---
  ensureSpace(40);
  page.drawText('Dispositifs de la charge', {
    x: MARGIN,
    y,
    size: 13,
    font: fonts.bold,
    color: ACCENT,
  });
  y -= 18;

  if (cycle.items.length === 0) {
    page.drawText('Aucun dispositif (cycle de test ou charge vide).', {
      x: MARGIN,
      y,
      size: 10,
      font: fonts.regular,
      color: MUTED,
    });
    y -= 16;
  } else {
    ensureSpace(30);
    y = drawTableColumnHeaders(page, fonts, y);

    const idMaxWidth = A4_WIDTH - MARGIN - COLS.ids;

    for (const item of cycle.items) {
      const uniqueIds =
        item.instances.length > 0
          ? item.instances
              .slice()
              .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
              .map((inst) => inst.uniqueId)
          : [];

      // Espace minimal pour la ligne d’infos + au moins une ligne d’identifiant.
      if (y - (ROW_FONT_SIZE + ID_FONT_SIZE + 20) < MARGIN) {
        startTableContinuationPage();
      }

      // Métadonnées de la ligne (nom, catégorie, qté, DLU) — une seule fois.
      page.drawText(
        truncateToWidth(item.deviceNameFrozen, fonts.regular, ROW_FONT_SIZE, 120),
        { x: COLS.name, y, size: ROW_FONT_SIZE, font: fonts.regular, color: INK },
      );
      // Catégorie facultative : tiret cadratin si absente (chaîne vide en base).
      const categoryLabel = item.deviceCategoryFrozen.trim() || '—';
      page.drawText(
        truncateToWidth(categoryLabel, fonts.regular, ROW_FONT_SIZE, 110),
        {
          x: COLS.category,
          y,
          size: ROW_FONT_SIZE,
          font: fonts.regular,
          color: INK,
        },
      );
      page.drawText(String(item.quantity), {
        x: COLS.qty,
        y,
        size: ROW_FONT_SIZE,
        font: fonts.regular,
        color: INK,
      });
      page.drawText(formatDateFrPdf(item.dluDateFrozen), {
        x: COLS.dlu,
        y,
        size: ROW_FONT_SIZE,
        font: fonts.regular,
        color: INK,
      });

      if (uniqueIds.length === 0) {
        page.drawText('—', {
          x: COLS.ids,
          y,
          size: ID_FONT_SIZE,
          font: fonts.regular,
          color: INK,
        });
        y -= ROW_FONT_SIZE + 8;
        continue;
      }

      // Pagination ligne à ligne des identifiants (jamais hors bas de page).
      let lineBuffer = '';
      let idsCursorY = y;

      const flushIdLine = (content: string) => {
        // Nouvelle page si la prochaine ligne d’identifiant sortirait.
        if (idsCursorY - ID_FONT_SIZE < MARGIN) {
          startTableContinuationPage();
          // Rappel du dispositif en cours de suite.
          page.drawText(
            truncateToWidth(
              `${item.deviceNameFrozen} (suite)`,
              fonts.regular,
              ROW_FONT_SIZE,
              120,
            ),
            {
              x: COLS.name,
              y,
              size: ROW_FONT_SIZE,
              font: fonts.regular,
              color: MUTED,
            },
          );
          y -= ROW_FONT_SIZE + 4;
          idsCursorY = y;
        }

        page.drawText(content, {
          x: COLS.ids,
          y: idsCursorY,
          size: ID_FONT_SIZE,
          font: fonts.regular,
          color: INK,
        });
        idsCursorY -= ID_FONT_SIZE + ID_LINE_GAP;
      };

      for (const id of uniqueIds) {
        const candidate = lineBuffer ? `${lineBuffer}, ${id}` : id;
        if (fonts.regular.widthOfTextAtSize(candidate, ID_FONT_SIZE) <= idMaxWidth) {
          lineBuffer = candidate;
        } else {
          if (lineBuffer) {
            flushIdLine(lineBuffer);
          }
          // Identifiant trop long seul : wrap caractère (cas rare).
          if (fonts.regular.widthOfTextAtSize(id, ID_FONT_SIZE) > idMaxWidth) {
            const parts = wrapTextToLines(id, fonts.regular, ID_FONT_SIZE, idMaxWidth);
            for (const part of parts) {
              flushIdLine(part);
            }
            lineBuffer = '';
          } else {
            lineBuffer = id;
          }
        }
      }
      if (lineBuffer) {
        flushIdLine(lineBuffer);
      }

      y = Math.min(y - ROW_FONT_SIZE - 8, idsCursorY - 4);
    }
  }

  // --- Pièces jointes ---
  if (y - 50 < MARGIN) {
    const next = startContinuationPage(doc);
    page = next.page;
    y = next.y;
  } else {
    y -= 8;
    drawHLine(page, y, MARGIN, A4_WIDTH - MARGIN);
    y -= 22;
  }

  page.drawText('Pièces jointes', {
    x: MARGIN,
    y,
    size: 13,
    font: fonts.bold,
    color: ACCENT,
  });
  y -= 16;

  if (attachmentNames.length === 0) {
    page.drawText('Aucune pièce jointe rattachée à ce cycle.', {
      x: MARGIN,
      y,
      size: 10,
      font: fonts.regular,
      color: MUTED,
    });
  } else {
    page.drawText(
      `${attachmentNames.length} pièce${attachmentNames.length > 1 ? 's' : ''} jointe${attachmentNames.length > 1 ? 's' : ''} :`,
      {
        x: MARGIN,
        y,
        size: 10,
        font: fonts.regular,
        color: MUTED,
      },
    );
    y -= 14;
    for (const name of attachmentNames) {
      ensureSpace(16);
      const lines = wrapTextToLines(`• ${name}`, fonts.regular, 10, contentWidth);
      for (const line of lines) {
        ensureSpace(14);
        page.drawText(line, {
          x: MARGIN,
          y,
          size: 10,
          font: fonts.regular,
          color: INK,
        });
        y -= 13;
      }
    }
  }

  const bytes = await doc.save();
  const filename = `rapport-cycle-${cycle.cycleNumber}.pdf`;
  return { bytes, filename };
}
