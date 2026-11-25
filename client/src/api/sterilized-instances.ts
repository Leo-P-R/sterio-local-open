/**
 * Client API — recherche d’exemplaires stérilisés (autocomplete dossiers).
 */

import type { SterilizedInstanceSearchHit } from '@sterio/shared';

import { requestJson } from './request';

/**
 * Autocomplete : recherche contains sur unique_id et nom de dispositif figé.
 */
export function searchSterilizedInstances(
  q: string,
  limit = 15,
): Promise<SterilizedInstanceSearchHit[]> {
  const params = new URLSearchParams({
    q,
    limit: String(limit),
  });
  return requestJson<SterilizedInstanceSearchHit[]>(
    `/api/sterilized-instances?${params.toString()}`,
  );
}
