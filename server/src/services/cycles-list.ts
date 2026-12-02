/**
 * Service métier — liste paginée et statistiques mensuelles des cycles (PRD §6.1, M5).
 *
 * Module extrait de cycles.ts pour limiter la taille du fichier cœur ;
 * réexporté par cycles.ts pour compatibilité des imports existants.
 */

import { and, count, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type {
  CurrentMonthStats,
  CycleListFilters,
  CycleListItem,
  CycleListResponse,
  CycleStatus,
} from '@sterio/shared';
import { todayIsoDateLocal } from '@sterio/shared';

import type { SterioDb } from '../db/index.js';
import {
  attachments,
  cycleItems,
  cycles,
  operators,
  sterilizers,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { requireIsoDate } from '../utils/dates.js';

/** Taille de page par défaut / maximale pour la liste des cycles. */
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/** Vérifie qu'un numéro de cycle est un entier strictement positif. */
function requirePositiveCycleNumber(value: unknown): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(
      'Le numéro de cycle doit être un entier strictement positif.',
      400,
      'VALIDATION_ERROR',
    );
  }
  return num;
}

/** Vérifie qu'un identifiant de ressource est un entier positif. */
function requirePositiveId(value: unknown, label: string): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(`${label} invalide.`, 400, 'VALIDATION_ERROR');
  }
  return num;
}

/**
 * Bornes ISO `YYYY-MM-DD` du mois calendaire local en cours.
 */
export function currentMonthDateBounds(today = todayIsoDateLocal()): {
  dateFrom: string;
  dateTo: string;
} {
  const [yearStr, monthStr] = today.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    dateFrom: `${yearStr}-${monthStr}-01`,
    dateTo: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

/**
 * Statistiques du mois calendaire en cours (PRD §6.1 / §7.5).
 */
export async function getCurrentMonthStats(
  db: SterioDb,
  userId: number,
): Promise<CurrentMonthStats> {
  // Une seule paire de bornes : le libellé du mois et le SQL décrivent le même intervalle.
  const { dateFrom, dateTo } = currentMonthDateBounds();

  const [cyclesRow] = await db
    .select({ value: count() })
    .from(cycles)
    .where(
      and(
        eq(cycles.userId, userId),
        gte(cycles.cycleDate, dateFrom),
        lte(cycles.cycleDate, dateTo),
      ),
    );

  const [devicesRow] = await db
    .select({
      value: sql<number>`coalesce(sum(${cycleItems.quantity}), 0)`,
    })
    .from(cycleItems)
    .innerJoin(cycles, eq(cycleItems.cycleId, cycles.id))
    .where(
      and(
        eq(cycles.userId, userId),
        eq(cycles.status, 'conforme'),
        gte(cycles.cycleDate, dateFrom),
        lte(cycles.cycleDate, dateTo),
      ),
    );

  return {
    devicesSterilized: Number(devicesRow?.value ?? 0),
    cyclesCount: cyclesRow?.value ?? 0,
    month: dateFrom.slice(0, 7),
  };
}

/**
 * Liste paginée des cycles, du plus récent au plus ancien, avec filtres combinables.
 */
export async function listCycles(
  db: SterioDb,
  userId: number,
  filters: CycleListFilters = {},
): Promise<CycleListResponse> {
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(filters.pageSize) || DEFAULT_PAGE_SIZE),
  );
  const offset = (page - 1) * pageSize;

  const conditions = [eq(cycles.userId, userId)];

  if (filters.dateFrom) {
    const dateFrom = requireIsoDate(filters.dateFrom, 'La date de début');
    conditions.push(gte(cycles.cycleDate, dateFrom));
  }
  if (filters.dateTo) {
    const dateTo = requireIsoDate(filters.dateTo, 'La date de fin');
    conditions.push(lte(cycles.cycleDate, dateTo));
  }
  if (
    filters.dateFrom &&
    filters.dateTo &&
    requireIsoDate(filters.dateFrom) > requireIsoDate(filters.dateTo)
  ) {
    throw new AppError(
      'La date de début ne peut pas être postérieure à la date de fin.',
      400,
      'VALIDATION_ERROR',
    );
  }
  if (filters.sterilizerId != null) {
    conditions.push(
      eq(cycles.sterilizerId, requirePositiveId(filters.sterilizerId, 'Stérilisateur')),
    );
  }
  if (filters.operatorId != null) {
    conditions.push(
      eq(cycles.operatorId, requirePositiveId(filters.operatorId, 'Opérateur')),
    );
  }
  if (filters.status) {
    if (!['conforme', 'non_conforme', 'test'].includes(filters.status)) {
      throw new AppError('Statut de cycle invalide.', 400, 'VALIDATION_ERROR');
    }
    conditions.push(eq(cycles.status, filters.status));
  }
  if (filters.cycleNumber != null) {
    conditions.push(
      eq(cycles.cycleNumber, requirePositiveCycleNumber(filters.cycleNumber)),
    );
  }

  if (filters.deviceId != null || (filters.device && filters.device.trim())) {
    const deviceConditions = [];
    if (filters.deviceId != null) {
      deviceConditions.push(
        eq(cycleItems.deviceId, requirePositiveId(filters.deviceId, 'Dispositif')),
      );
    }
    if (filters.device && filters.device.trim()) {
      const needle = `%${filters.device.trim().toLowerCase()}%`;
      deviceConditions.push(
        sql`lower(${cycleItems.deviceNameFrozen}) like ${needle}`,
      );
    }
    conditions.push(
      sql`exists (
        select 1 from ${cycleItems}
        where ${cycleItems.cycleId} = ${cycles.id}
        and ${and(...deviceConditions)}
      )`,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow] = await db
    .select({ value: count() })
    .from(cycles)
    .where(whereClause);
  const total = totalRow?.value ?? 0;

  const rows = await db
    .select({
      id: cycles.id,
      cycleDate: cycles.cycleDate,
      cycleNumber: cycles.cycleNumber,
      sterilizerId: cycles.sterilizerId,
      sterilizerName: sterilizers.name,
      sterilizerShortCode: sterilizers.shortCode,
      operatorId: cycles.operatorId,
      operatorName: operators.name,
      status: cycles.status,
      createdAt: cycles.createdAt,
      updatedAt: cycles.updatedAt,
    })
    .from(cycles)
    .innerJoin(sterilizers, eq(cycles.sterilizerId, sterilizers.id))
    .innerJoin(operators, eq(cycles.operatorId, operators.id))
    .where(whereClause)
    .orderBy(desc(cycles.cycleDate), desc(cycles.cycleNumber), desc(cycles.id))
    .limit(pageSize)
    .offset(offset);

  const cycleIds = rows.map((row) => row.id);
  const deviceCountByCycleId = new Map<number, number>();
  const hasAttachmentsByCycleId = new Map<number, boolean>();

  if (cycleIds.length > 0) {
    const qtyRows = await db
      .select({
        cycleId: cycleItems.cycleId,
        value: sql<number>`coalesce(sum(${cycleItems.quantity}), 0)`,
      })
      .from(cycleItems)
      .where(
        and(
          eq(cycleItems.userId, userId),
          inArray(cycleItems.cycleId, cycleIds),
        ),
      )
      .groupBy(cycleItems.cycleId);

    for (const qtyRow of qtyRows) {
      deviceCountByCycleId.set(qtyRow.cycleId, Number(qtyRow.value));
    }

    const attRows = await db
      .select({
        cycleId: attachments.cycleId,
        value: count(),
      })
      .from(attachments)
      .where(
        and(
          eq(attachments.userId, userId),
          inArray(attachments.cycleId, cycleIds),
        ),
      )
      .groupBy(attachments.cycleId);

    for (const attRow of attRows) {
      hasAttachmentsByCycleId.set(attRow.cycleId, attRow.value > 0);
    }
  }

  const items: CycleListItem[] = rows.map((row) => ({
    id: row.id,
    cycleDate: row.cycleDate,
    cycleNumber: row.cycleNumber,
    sterilizerId: row.sterilizerId,
    sterilizerName: row.sterilizerName,
    sterilizerShortCode: row.sterilizerShortCode,
    operatorId: row.operatorId,
    operatorName: row.operatorName,
    status: row.status as CycleStatus,
    deviceCount: deviceCountByCycleId.get(row.id) ?? 0,
    hasAttachments: hasAttachmentsByCycleId.get(row.id) ?? false,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));

  return { items, total, page, pageSize };
}
