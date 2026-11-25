/**
 * En-têtes de sécurité HTTP.
 *
 * Le serveur n'écoute que sur la boucle locale, en HTTP. La politique de
 * contenu reste same-origin pour la page servie par Fastify. Pas d'en-tête
 * de transport strict : il ne s'applique pas à cette origine.
 */

import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Scripts, styles, polices et images same-origin. Les styles inline restent
 * autorisés (modules CSS injectés au chargement). Pas de cadre tiers.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * Hook onSend : pose les en-têtes de sécurité sur chaque réponse.
 */
export async function applySecurityHeaders(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  void reply.header('X-Content-Type-Options', 'nosniff');
  void reply.header('X-Frame-Options', 'DENY');
  void reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  void reply.header(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()',
  );
  void reply.header('X-DNS-Prefetch-Control', 'off');
  void reply.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
}
