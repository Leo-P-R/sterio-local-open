/**
 * Vérification de version macOS (jalon L4).
 *
 * Ce module n’importe pas Electron. Il compare les versions, lit le tag
 * publié quand on lui donne un `fetch`, et mémorise le résultat dans
 * `config.json` sous la clé `updateCheck`. Les autres clés du document
 * (fenêtre, sauvegardes) sont recopiées.
 *
 * Les règles pures vivent dans `shared/src/update.ts` pour que le bandeau
 * et les tests affichent exactement le même libellé.
 */

import type { DesktopUpdateStatus } from '../../shared/src/index.js';
import {
  DOWNLOAD_PAGE_URL,
  GITHUB_LATEST_RELEASE_URL,
  isNewerRelease,
  shouldRunScheduledCheck,
  unsupportedUpdateStatus,
  versionWithoutPrefix,
} from '../../shared/src/update.js';
import {
  readWorkstationDocument,
  updateWorkstationDocument,
} from '../../server/src/desktop/workstation-file.js';

export {
  DOWNLOAD_PAGE_URL,
  GITHUB_LATEST_RELEASE_URL,
  UPDATE_CHECK_INTERVAL_MS,
  isNewerRelease,
  isVersionCheckRequest,
  shouldRunScheduledCheck,
  unsupportedUpdateStatus,
  updateBannerLabel,
  versionWithoutPrefix,
} from '../../shared/src/update.js';

/** Délai maximum d’une lecture de la release. Au-delà, on fait comme si on était hors ligne. */
export const RELEASE_REQUEST_TIMEOUT_MS = 8_000;

/** Horodatage du dernier contrôle réussi et version affichable, s’il y en a une. */
export interface UpdateCheckRecord {
  checkedAt: string;
  availableVersion: string | null;
}

/** Mémoire du contrôle en cours, sans le drapeau `supported` (toujours vrai sur macOS). */
export interface UpdateMemory {
  state: 'pending' | 'current' | 'available' | 'unavailable';
  availableVersion: string | null;
  checkedAt: string | null;
}

/**
 * Version plus récente que l’application, sans le `v`, ou `null`.
 * Un tag illisible ou déjà installé ne s’affiche pas.
 */
function displayableVersion(appVersion: string, candidate: string | null): string | null {
  if (candidate === null || candidate.trim() === '') {
    return null;
  }
  if (!isNewerRelease(appVersion, candidate)) {
    return null;
  }
  return versionWithoutPrefix(candidate);
}

/**
 * Reprend l’état au démarrage.
 * Un contrôle de moins de 24 heures évite un aller-retour réseau.
 * Une version déjà connue reste affichable même si le prochain contrôle est dû.
 */
export function restoreUpdateMemory(
  appVersion: string,
  stored: UpdateCheckRecord | null,
  nowMs: number,
): UpdateMemory {
  const known = displayableVersion(appVersion, stored?.availableVersion ?? null);
  if (stored === null || shouldRunScheduledCheck(stored.checkedAt, nowMs)) {
    return {
      state: 'pending',
      availableVersion: known,
      checkedAt: stored?.checkedAt ?? null,
    };
  }
  if (known) {
    return {
      state: 'available',
      availableVersion: known,
      checkedAt: stored.checkedAt,
    };
  }
  return {
    state: 'current',
    availableVersion: null,
    checkedAt: stored.checkedAt,
  };
}

/** Résultat d’une lecture : nouvel état, et document à écrire seulement en cas de succès. */
export interface ReleaseCheckOutcome {
  memory: UpdateMemory;
  /** `null` après un échec : `checkedAt` ne bouge pas, on réessaiera au prochain lancement. */
  persist: UpdateCheckRecord | null;
}

/**
 * Applique le tag lu, ou l’absence de tag.
 * `tag === null` couvre le hors-ligne, le 404 et le JSON inattendu.
 * Une version déjà connue reste en place pour ne pas effacer le bandeau.
 */
export function outcomeAfterReleaseTag(
  appVersion: string,
  previous: UpdateMemory,
  tag: string | null,
  nowIso: string,
): ReleaseCheckOutcome {
  if (tag === null) {
    const known = displayableVersion(appVersion, previous.availableVersion);
    if (known) {
      return {
        memory: {
          state: 'available',
          availableVersion: known,
          checkedAt: previous.checkedAt,
        },
        persist: null,
      };
    }
    return {
      memory: {
        state: 'unavailable',
        availableVersion: null,
        checkedAt: previous.checkedAt,
      },
      persist: null,
    };
  }

  const known = displayableVersion(appVersion, tag);
  if (known) {
    return {
      memory: {
        state: 'available',
        availableVersion: known,
        checkedAt: nowIso,
      },
      persist: { checkedAt: nowIso, availableVersion: known },
    };
  }
  return {
    memory: {
      state: 'current',
      availableVersion: null,
      checkedAt: nowIso,
    },
    persist: { checkedAt: nowIso, availableVersion: null },
  };
}

/**
 * Lit `updateCheck`. Une forme inattendue vaut « jamais vérifié » :
 * le poste démarre, et le prochain contrôle macOS refera la lecture.
 */
export function readUpdateCheck(dataDir: string): UpdateCheckRecord | null {
  const raw = readWorkstationDocument(dataDir).updateCheck;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.checkedAt !== 'string') {
    return null;
  }
  const availableVersion = record.availableVersion;
  if (availableVersion !== null && typeof availableVersion !== 'string') {
    return null;
  }
  return {
    checkedAt: record.checkedAt,
    availableVersion:
      typeof availableVersion === 'string' && availableVersion.trim() !== ''
        ? availableVersion
        : null,
  };
}

/**
 * Écrit `updateCheck` en recopiant le document courant.
 * Ne passe pas par `writeWorkstationConfig` : cette fonction ne connaît
 * que la fenêtre et le dernier dossier de téléchargement.
 */
export function writeUpdateCheck(dataDir: string, record: UpdateCheckRecord): void {
  updateWorkstationDocument(dataDir, (current) => ({
    ...current,
    updateCheck: {
      checkedAt: record.checkedAt,
      availableVersion: record.availableVersion,
    },
  }));
}

/**
 * Lit le tag `tag_name` de la dernière release.
 * Tout échec (réseau, statut autre que 200, JSON sans tag) renvoie `null`
 * sans écrire sur la console : l’interface reste silencieuse.
 */
export async function readLatestReleaseTag(fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const response = await fetchImpl(GITHUB_LATEST_RELEASE_URL, {
      method: 'GET',
      headers: {
        'User-Agent': 'Sterio',
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(RELEASE_REQUEST_TIMEOUT_MS),
    });
    if (response.status !== 200) {
      return null;
    }
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object') {
      return null;
    }
    const tag = (body as { tag_name?: unknown }).tag_name;
    if (typeof tag !== 'string') {
      return null;
    }
    return tag;
  } catch {
    return null;
  }
}

/** Contrôle en mémoire pour le pont Electron. Les tests injectent le `fetch`. */
export interface VersionCheckController {
  getStatus(): DesktopUpdateStatus;
  checkForUpdate(options: { manual: boolean }): Promise<DesktopUpdateStatus>;
}

function darwinStatus(memory: UpdateMemory): DesktopUpdateStatus {
  return {
    supported: true,
    availableVersion: memory.availableVersion,
    downloadPageUrl: DOWNLOAD_PAGE_URL,
    state: memory.state,
  };
}

/** Laisse passer le fetch tel quel. Les tests n’installent pas l’audit réseau. */
function passThroughTraffic<T>(action: () => Promise<T>): Promise<T> {
  return action();
}

/**
 * Contrôle de version du poste.
 * Hors macOS, aucune lecture disque ni réseau : l’état est `unsupported`.
 * Sur macOS, un contrôle automatique de moins de 24 heures ne rappelle pas GitHub.
 * `manual: true` ignore ce délai.
 *
 * `withTraffic` entoure le `fetch` pour que l’audit réseau ignore les
 * sockets de cette seule requête. Les tests passent l’identité.
 */
export function createVersionCheckController(options: {
  appVersion: string;
  platform: string;
  dataDir: string;
  fetchImpl: typeof fetch;
  now?: () => Date;
  withTraffic?: <T>(action: () => Promise<T>) => Promise<T>;
}): VersionCheckController {
  if (options.platform !== 'darwin') {
    return {
      getStatus: () => unsupportedUpdateStatus(),
      checkForUpdate: () => Promise.resolve(unsupportedUpdateStatus()),
    };
  }

  const clock = options.now ?? (() => new Date());
  const traffic = options.withTraffic ?? passThroughTraffic;

  let memory = restoreUpdateMemory(
    options.appVersion,
    readUpdateCheck(options.dataDir),
    clock().getTime(),
  );
  let queue: Promise<void> = Promise.resolve();

  async function runCheck(manual: boolean): Promise<DesktopUpdateStatus> {
    if (!manual && !shouldRunScheduledCheck(memory.checkedAt, clock().getTime())) {
      return darwinStatus(memory);
    }

    const checkedAtBefore = memory.checkedAt;
    memory = { ...memory, state: 'pending' };
    const tag = await traffic(() => readLatestReleaseTag(options.fetchImpl));
    const outcome = outcomeAfterReleaseTag(
      options.appVersion,
      memory,
      tag,
      clock().toISOString(),
    );
    memory = outcome.memory;
    if (outcome.persist) {
      try {
        writeUpdateCheck(options.dataDir, outcome.persist);
      } catch {
        // Le bandeau reste affiché pour cette session. L’horodatage disque
        // n’ayant pas bougé, on garde l’ancien en mémoire pour réessayer.
        memory = { ...memory, checkedAt: checkedAtBefore };
      }
    }
    return darwinStatus(memory);
  }

  return {
    getStatus: () => darwinStatus(memory),
    checkForUpdate: (request) => {
      const run = queue.then(async () => {
        try {
          return await runCheck(request.manual);
        } catch {
          const failed = outcomeAfterReleaseTag(
            options.appVersion,
            memory,
            null,
            clock().toISOString(),
          );
          memory = failed.memory;
          return darwinStatus(memory);
        }
      });
      queue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}
