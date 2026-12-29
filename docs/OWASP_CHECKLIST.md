# OWASP_CHECKLIST.md — Top 10 (édition 2021) — hpph.net

> Audit Phase 7.3 (2026-12-21). `npm audit --omit=dev` : **0 vulnérabilité** après
> corrections (voir §A06). Chaque ligne cite la mitigation concrète dans le code
> et, quand applicable, le test E2E/unitaire qui la prouve.

| # | Vulnérabilité | Statut | Mitigation (preuve) |
|---|---|---|---|
| A01 | Broken Access Control | ✅ | RBAC 4 rôles (`hpp-rbac.ts` + `withGestion`/`withClientScope`) + isolation clientId partout ; Playwright `06-rbac-isolation-matrix` + phase4/5/6.5 isolation A↔B (403/404) ; 47/47 E2E |
| A02 | Cryptographic Failures | ✅ | bcrypt-10 (`hpp-auth.ts`), JWT HS256 secrets ≥ 32 chars `.env`, refresh hashés SHA256, HTTPS force (HSTS 2 ans + subdomains), WebAuthn ES256 (attestation vérifiée serveur), TOTP RFC 6238 |
| A03 | Injection | ✅ | Prisma ORM (0 SQL raw hors `SELECT 1` health), zod sur tous les payloads API, React escaping ; tests d'injection unitaires (rate-limit/hardening) |
| A04 | Insecure Design | ✅ | Threat model Phase 0 (LEGAL_COMPLIANCE.md + VERIFICATION_ARCHITECTURE_APP_METIER.md), décisions tranchées et ratifiées (DECISIONS_LOG.md), immuabilité factures ISSUED testée (phase3 S8) |
| A05 | Security Misconfiguration | ✅ | Headers CSP/HSTS/XCTO/XFO/Permissions-Policy sur toutes les réponses (`next.config.ts`) — vérifiés en prod (PHASE_6_NOTES §6) ; UFW 443 corrigé INC-7 ; Basic Auth sur staging/status (B-4) |
| A06 | Vulnerable Components | ✅ | `npm audit --omit=dev` = **0 vuln** au 2026-12-21 : next 16.1.1→16.5.3 (critical DoS images corrigé), next-auth + @mdxeditor/editor + react-syntax-highlighter **retirés** (0 import, critical Auth.js + highs), sharp 0.34→0.35.6 (libvips CVE), transitives rafraîchies |
| A07 | Identification & Auth Failures | ✅ | MFA TOTP staff (enrôlement 1re connexion, D5) + brute force 429 (rate limit 5/min/IP auth-login) + WebAuthn (challenge usage unique, counter anti-replay, TTL 5 min, purge cron 7.4) + logout-all + tokenVersion ; tests unitaires auth (96 %) + E2E phase5 S6/S7 |
| A08 | Software & Data Integrity | ✅ | AuditLog exhaustif (60+ actions, PHASE_6_NOTES §6.7), PDF factures figés + hashés (sha256 disque, immuabilité), numérotation légale sans trou (phase3 S9), backups horaires + checksums SHA256 |
| A09 | Logging & Monitoring Failures | ✅ | AuditLog + logs JSON PM2 + pm2-logrotate + X-Request-Id ; **Sentry branché dormant** (instrumentation + scrubbing PII `hpp-sentry.ts`, activation 15 min dès DSN — SENTRY_SETUP.md) ; Uptime Kuma 4 monitors |
| A10 | Server-Side Request Forgery (SSRF) | ✅ | Aucun fetch vers URL fournie par l'utilisateur ; endpoints push/SMTP vers hôtes fixes ; uploads validés magic bytes + ClamAV + UUID renommés + path traversal impossible (phase4 S6-S8) |

## Corrections appliquées pendant l'audit (Phase 7)

| Correction | Avant | Après | Justification |
|---|---|---|---|
| `next` 16.1.1 → **16.5.3** | critical : DoS self-hosted image optimization | fixé | patchs sécurité Next.js (même majeure, 688/688 tests verts + smoke prod) |
| `next-auth` **retiré** | critical : Auth.js email normalizer | fixé | 0 import dans src/ — dépendance morte |
| `@mdxeditor/editor` **retiré** | moderate + js-yaml high (transitive) | fixé | 0 import |
| `react-syntax-highlighter` **retiré** | moderate (prismjs/refractor) | fixé | 0 import |
| `sharp` 0.34.3 → **0.35.6** | high : CVE libvips | fixé | smoke next/image 200 + suite verte |

## Restes connus (acceptés, documentés)

- CSP `script-src 'self' 'unsafe-inline'` : pragmatique Next.js (hydratation) —
  upgrade nonce-based documenté comme durcissement futur (DECISIONS_LOG D-P7-CSP).
- Rate limit `/api/health` absent (volontaire : endpoint de supervision) — cache
  10 s ajouté en Phase 7 pour absorber la charge (D-P7-HEALTH).
