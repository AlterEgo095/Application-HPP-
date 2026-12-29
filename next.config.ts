import type { NextConfig } from "next";

/**
 * Security headers (Phase 6 §4.1) — appliqués à toutes les réponses.
 * - HSTS : 2 ans + subdomains (le TLS est terminé par Cloudflare, l'origin sert aussi en HTTPS)
 * - CSP : pragmatique Next.js — 'unsafe-inline' requis pour les scripts inline d'hydratation
 *   Next (upgrade vers nonce-based via middleware prévu Phase 7) ; frame-ancestors 'none'
 *   remplace X-Frame-Options (les deux sont envoyés par rétro-compatibilité).
 * - Permissions-Policy : caméra limitée à same-origin (scanner QR /gestion/scan).
 */
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  },
]

const nextConfig: NextConfig = {
  output: "standalone",
  // Dossier de build conditionnel : permet d'exécuter `next build` vers .next-prod
  // sans écraser le dossier .next utilisé par le dev server en cours.
  distDir: process.env.HPP_DIST_DIR || ".next",
  // Vérification TypeScript réactivée au build (conformément à l'audit de production).
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
  images: {
    // Images services avec ou sans query de cache-busting (?v=2)
    localPatterns: [{ pathname: "/**" }],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
};

export default nextConfig;
