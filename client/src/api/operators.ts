/**
 * Client API — opérateurs de stérilisation (PRD §6.4).
 */

import type {
  CreateOperatorInput,
  Operator,
  UpdateOperatorInput,
} from '@sterio/shared';

import { requestJson } from './request';

/** Liste tous les opérateurs (actifs et archivés). */
export function fetchOperators(): Promise<Operator[]> {
  return requestJson<Operator[]>('/api/operators');
}

/** Liste uniquement les opérateurs actifs. */
export function fetchActiveOperators(): Promise<Operator[]> {
  return requestJson<Operator[]>('/api/operators?activeOnly=true');
}

/** Ajoute un nouvel opérateur. */
export function createOperator(input: CreateOperatorInput): Promise<Operator> {
  return requestJson<Operator>('/api/operators', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Renomme un opérateur existant. */
export function updateOperator(id: number, input: UpdateOperatorInput): Promise<Operator> {
  return requestJson<Operator>(`/api/operators/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Archive un opérateur. */
export function archiveOperator(id: number): Promise<Operator> {
  return requestJson<Operator>(`/api/operators/${id}/archive`, { method: 'POST' });
}

/** Réactive un opérateur archivé. */
export function unarchiveOperator(id: number): Promise<Operator> {
  return requestJson<Operator>(`/api/operators/${id}/unarchive`, { method: 'POST' });
}
