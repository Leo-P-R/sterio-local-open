/**
 * Journal des requêtes qui quitteraient la machine (R10).
 *
 * Le rendu passe par la session Chromium. Le process principal passe par
 * `fetch` et par les sockets. Les deux écrivent la même liste. Une requête
 * de bouclage (le serveur local, les outils de développement) n’est pas
 * notée. Les liens https ouverts dans le navigateur du système ne passent
 * pas par ici : c’est un geste de l’utilisateur, pas une requête de l’app.
 */

import net from 'node:net';

import { session } from 'electron';

import {
  isLocalRequestUrl,
  shouldAuditFetchUrl,
  shouldAuditTcpHost,
} from './network-policy.js';

/** Mémorise une URL qui n’est pas locale. */
export type ExternalRequestRecord = (url: string) => void;

/**
 * Nombre de lectures de release en cours.
 * Les sockets ouvertes pendant ce compteur appartiennent à ce fetch :
 * undici se connecte à une adresse, pas au nom du dépôt.
 */
let versionCheckDepth = 0;

/**
 * Entoure l’appel GitHub pour ne pas journaliser ses sockets.
 * À placer après l’installation de l’audit. Toute autre URL reste notée.
 */
export async function withVersionCheckTraffic<T>(action: () => Promise<T>): Promise<T> {
  versionCheckDepth += 1;
  try {
    return await action();
  } finally {
    versionCheckDepth -= 1;
  }
}

function versionCheckInProgress(): boolean {
  return versionCheckDepth > 0;
}

/** Intercepte `fetch` et les connexions TCP du process principal. */
export function installNodeOutboundAudit(record: ExternalRequestRecord): void {
  const originalFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (shouldAuditFetchUrl(url, process.platform)) {
      record(url);
    }
    return originalFetch(input, init);
  };

  const originalConnect = net.Socket.prototype.connect;
  function connect(this: net.Socket, ...args: unknown[]): net.Socket {
    const first = args[0];
    if (typeof first === 'object' && first !== null) {
      const options = first as { host?: unknown; hostname?: unknown };
      const host =
        typeof options.host === 'string'
          ? options.host
          : typeof options.hostname === 'string'
            ? options.hostname
            : undefined;
      if (host && shouldAuditTcpHost(host, versionCheckInProgress())) {
        record(`tcp://${host}`);
      }
    } else if (typeof args[1] === 'string' && shouldAuditTcpHost(args[1], versionCheckInProgress())) {
      record(`tcp://${args[1]}`);
    }
    return originalConnect.apply(this, args as Parameters<typeof originalConnect>);
  }
  net.Socket.prototype.connect = connect as typeof originalConnect;
}

/**
 * Annule et note toute requête Chromium qui ne reste pas sur la machine.
 * Appelé après `ready`, avant le chargement de la page.
 */
export function installChromiumAudit(record: ExternalRequestRecord): void {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (!isLocalRequestUrl(details.url)) {
      record(details.url);
      callback({ cancel: true });
      return;
    }
    callback({});
  });
}
