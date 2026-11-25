/**
 * Client API — catalogue des dispositifs médicaux (PRD §6.2).
 */

import type {
  CreateDeviceInput,
  Device,
  UpdateDeviceInput,
} from '@sterio/shared';

import { requestJson } from './request';

/** Liste tous les dispositifs (actifs et archivés). */
export function fetchDevices(): Promise<Device[]> {
  return requestJson<Device[]>('/api/devices');
}

/** Liste uniquement les dispositifs actifs (préparation module Étiquettes). */
export function fetchActiveDevices(): Promise<Device[]> {
  return requestJson<Device[]>('/api/devices?activeOnly=true');
}

/** Crée un nouveau dispositif. */
export function createDevice(input: CreateDeviceInput): Promise<Device> {
  return requestJson<Device>('/api/devices', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Met à jour un dispositif existant. */
export function updateDevice(id: number, input: UpdateDeviceInput): Promise<Device> {
  return requestJson<Device>(`/api/devices/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Archive un dispositif. */
export function archiveDevice(id: number): Promise<Device> {
  return requestJson<Device>(`/api/devices/${id}/archive`, { method: 'POST' });
}

/** Réactive un dispositif archivé. */
export function unarchiveDevice(id: number): Promise<Device> {
  return requestJson<Device>(`/api/devices/${id}/unarchive`, { method: 'POST' });
}
