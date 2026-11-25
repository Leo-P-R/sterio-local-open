/**
 * Client HTTP de base — requêtes JSON typées vers l’API Stério.
 *
 * Appel simple : le navigateur n’envoie ni ne stocke de cookie.
 * L’application locale n’a pas de session.
 */

import type { ApiErrorBody } from '@sterio/shared';

/** Erreur API avec code métier. */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Prépare un `fetch` sans cookie.
 * Ne pose pas `Content-Type` (le laisser à l’appelant : JSON ou multipart).
 */
export function apiFetchInit(init: RequestInit = {}): RequestInit {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };

  return {
    ...init,
    headers,
    credentials: 'omit',
  };
}

/**
 * Interroge l’API locale sans cookie et sans redirection.
 */
export async function apiFetch(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(path, apiFetchInit(init));
}

/**
 * Effectue une requête JSON vers l’API et normalise les erreurs.
 */
export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };

  if (init?.body !== undefined && init.body !== null) {
    headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
  }

  const response = await apiFetch(path, {
    ...init,
    headers,
  });

  if (!response.ok) {
    let message = `Erreur HTTP ${response.status}`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body?.error?.message) {
        message = body.error.message;
      }
      if (body?.error?.code) {
        code = body.error.code;
      }
    } catch {
      // Corps non JSON : message générique conservé.
    }
    throw new ApiClientError(message, response.status, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
