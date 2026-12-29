# PHASE 8G NOTES — Email in-app + ⌘K global search + Notes collaboratives

Date : 2026-12-25 · Statut : 8G-1/2/3 livrés + artefact déploiement prêt · Baseline préservée
Décisions : D-P8G-1..6 = A (calendrier D-P8G-5 = B reporté 8H) — cf. `DECISIONS_LOG.md`

---

## 1. Livré

### 8G-1 — Email composer (D-P8G-1/6)
| Fichier | Rôle |
|---|---|
| `prisma/schema.prisma` | + `EmailLog` (3 index : status+createdAt, sentBy, to) |
| `src/lib/hpp-mailer.ts` | `smtpConfigured()` · `createEmailLog` (PENDING + audit EMAIL_LOGGED) · `sendEmailLog` (dormant → PENDING/Sent/FAILED) · `retryPendingEmails` (batch 20, <24h, max 3) · `renderTemplate` (5 templates, valeurs échappées) · `resolveAttachments` (PDFs figés uniquement, max 5 / 25 Mo, racines uploads+invoices routées) · `sanitizeEmailBody` (DOMPurify serveur) |
| `src/app/api/gestion/emails/send/route.ts` | POST — ADMIN+COMMERCIAL, rate 10/min, zod |
| `src/app/api/gestion/emails/log/route.ts` | GET — filtres to/sentBy/status/date, metadata only |
| `src/app/api/gestion/emails/[id]/retry/route.ts` | POST — ADMIN only, audit EMAIL_RETRY |
| `src/components/hpp/email/email-composer.tsx` | BottomSheet : to/cc/template/subject/body (TipTap lazy)/PJ chips/preview DOMPurify client/confirmation obligatoire |
| `src/app/gestion/emails/page.tsx` | Historique + filtres statut + retry ADMIN + composer |
| `src/app/gestion/clients/[id]/page.tsx` | Menu fiche « Envoyer un email » (RBAC via session probe) |
| `src/app/api/cron/daily/route.ts` | + retry email NON-BLOQUANT + `emailsPending`/`emailRetry` |

### 8G-2 — ⌘K global search (D-P8G-2)
| Fichier | Rôle |
|---|---|
| `src/lib/hpp-search.ts` | `globalSearch` — FTS5 clients (hpp-fts réutilisé) + LIKE 7 catégories en Promise.all ; RBAC `CATEGORY_BY_ROLE` ; `sanitizeLikeQuery` |
| `src/app/api/gestion/search/route.ts` | GET — rate 20/min ; `?audit=true` ADMIN only |
| `src/components/hpp/command-palette.tsx` | cmdk : debounce 300 ms, groupes, ↑↓ Enter Escape, historique 5 requêtes (localStorage), empty/loading states |
| `src/components/hpp/command-palette-lazy.tsx` | Monture lazy (ssr:false) |
| `src/app/gestion/layout.tsx` | Palette montée 1× (toutes pages /gestion/*) |
| `src/components/hpp/app-header.tsx` | + bouton loupe (event `hpp:open-palette`) |

### 8G-3 — Notes collaboratives (D-P8G-3/4)
| Fichier | Rôle |
|---|---|
| `prisma/schema.prisma` | + `NoteComment` + `NoteReaction` (unique commentId+emoji+userId) + relation ClientNote.comments |
| `src/lib/hpp-notes-collab.ts` | `parseMentions` (@[userId] / @email, warnings) · `createComment` (sanitize + NOTE_MENTION + NOTE_COMMENT + audit) · `listComments` (réactions groupées, canEdit 5 min) · `editComment` (auteur, 5 min, diff mentions) · `deleteComment` (soft, auteur/ADMIN) · `addReaction`/`removeReaction` (idempotents) · `countComments` |
| `src/app/api/gestion/notes/[id]/comments/route.ts` | GET/POST — staff, rate 30/min |
| `src/app/api/gestion/notes/comments/[commentId]/route.ts` | PATCH/DELETE |
| `…/reactions/route.ts` + `…/reactions/[emoji]/route.ts` | POST/DELETE — 5 emojis fixes |
| `src/components/hpp/note-comments.tsx` | Sheet : fil + réactions toggle + `MentionInput` (autocomplete @, insert @[userId], Escape) |
| `src/components/hpp/note-card.tsx` | + bouton « Commentaires (N) » |
| `src/lib/hpp-notes.ts` | NOTE_SELECT + `_count.comments` (filtré archivedAt) |

### Transverse
- Migration `deploy-vps/phase8G-migration.sql` — 100% additive (3 tables + 7 index + 2 triggers note_8g_*), idempotente ×2, **garde FTS** (aucun DROP/DELETE ; vérifiée par gate deploy)
- Runner `scripts/apply-phase8G-migration.ts` (pattern 8F) — appliquée ×2 sur `db/custom.db` + `db/test-custom.db` (backup local T0 pris)
- Scripts déploiement `deploy-vps/phase8G-build.sh` + `phase8G-deploy.sh` (pattern 8E/8F : backup T0 → migration idempotente → swap sibling → HPP_COMMIT=phase8G + pm2 save → smoke 11 points → sceau QR avant/après)
- `next.config.ts` : `outputFileTracingIncludes` nodemailer (import dynamique non tracé par Turbopack)
- Tests : `tests-unit/email-8g.test.ts` (26) · `tests-unit/search-8g.test.ts` (14) · `tests-unit/notes-collab-8g.test.ts` (23) · `tests-e2e/21-email-8g.spec.ts` · `22-search-8g.spec.ts` · `23-notes-collab-8g.spec.ts` (3×3)

## 2. Non-régression

| Mesure | Avant 8G | Après 8G | Statut |
|---|---|---|---|
| Vitest | 562/562 (35 fichiers) | **625/625 (38 fichiers)** | ✅ 0 régression, +63 |
| Playwright | 58 | **67/67** (65 passés + 2 flaky passés au retry — flake = rate-limit `api` 120/min sous charge de suite, pas un défaut 8G) | ✅ +9 |
| TSC | 0 | 0 | ✅ |
| ESLint | 0/0 | 0/0 | ✅ |
| FTS5 | clients_fts 776/776 | inchangé (backfill resync après drift local pré-existant) | ✅ |
| Cron daily | ok:true | ok:true + `emailsPending` + `emailRetry.dormant` | ✅ (INC-12 préservé) |
| QR scellé | hors périmètre | 0 modification (sw.js intouché, qr.hpph.net intouché) | ✅ |

## 3. Métriques

- **Bundle** : initial inchangé — CommandPalette (cmdk), EmailComposer (TipTap), NoteComments 100% lazy (`dynamic ssr:false`) ; gates build prouvent les chunks client séparés ; AppHeader +1 icône. Somme chunks statiques gzip (méthode 8F) : 983 KB — hors initial load.
- **Artefact final** : `dist/hpp-phase8G-20261225T095815Z-standalone.tar.gz` (59 Mo) · sha256 `330bab85f333a2d5f3b15abaaae4340307f785fcccbb1f85f97f52d232636ac6` · 15/15 gates build OK (routes, page, prisma 8G, nodemailer, chunks lazy, SECRET-SCAN .env/.db absents).
- **Staging rehearsal locale** : standalone booté (port 3009, DB copiée) — health ok · emails/search/comments anon 401 · nodemailer chargé · tables 8G jointes · cron `{"ok":true,"emailsPending":13,"emailRetry":{"dormant":true}}`.

## 4. Incidents résolus pendant l'exécution

| # | Incident | Cause | Résolution |
|---|---|---|---|
| INC-8G-1 | POST comments 500 en e2e | Dev server démarré AVANT `prisma generate` (client sans modèles 8G) | Restart dev server ; appliqué aussi en prévention au VPS (deploy script fait le swap APRÈS migration) |
| INC-8G-2 | nodemailer absent du standalone | Turbopack ne trace pas l'import dynamique | `outputFileTracingIncludes` (D-P8G-9) + gate build |
| INC-8G-3 | Composer pré-sélectionnait toutes les PJ | `setAttachments(prefill.attachmentOptions)` au lieu de `[]` | Corrigé ; chip toggle vérifié par e2e T2 |
| INC-8G-4 | 2 e2e flaky (seed POST clients non-ok au 1er essai) | Bucket `api` 120/min/IP sous charge de suite complète | Passent au retry (retries=1) — pas de défaut produit ; documenté |
| INC-8G-5 | Draft du composer de commentaires réinitialisé à chaque re-render du parent fiche | `note` = nouvel objet par render → effet de reset re-exécuté | Refs stables (`noteId`, `onCountChangeRef`, `excerptRef`) — deps effet `open + noteId` ; découvert par la vérification Agent Browser, corrigé et re-vérifié (commentaire + 👍 persistés en DB) |
| INC-8G-6 | Build production tué (OOM) | Dev server + build concurrents sur 4 Go RAM | Dev server arrêté pendant le build puis relancé (health OK) |

## 5. Sécurité (checklist §7 du brief)

- ❌ Aucun `db push` — SQL versionné + runner uniquement ✅
- ❌ Envoi email automatique — confirmation modal + action explicite ✅
- ❌ Body email dans AuditLog — metadata only, tests assertent l'absence ✅
- Rate limits : email 10/min · search 20/min · comment 30/min ✅
- RBAC : emails ADMIN+COMMERCIAL (retry ADMIN) · search matrice stricte §7 · notes staff-only ✅
- Mentions : serveur uniquement, user inconnu → warning ✅ · push via notify() (sw.js 0 modification) ✅
- Sanitization : FTS5 (`sanitizeFtsQuery`) + LIKE (`% _ \ → espace`) + body DOMPurify serveur ✅
- Soft delete uniquement (commentaires archivedAt) ✅ · QR scellé intouché ✅ · 0 PII localStorage (requêtes seulement) ✅

## 6. Déploiement prod (8G-4) — procédure prête

1. `bash deploy-vps/phase8G-build.sh` (sur la machine de build) → artefact + sha256
2. `python3 deploy-vps/sftp_put.py dist/hpp-phase8G-<ts>-standalone.tar.gz /opt/HPP-APP/deploy-vps/` + migration SQL
3. Sur le VPS : `EXPECTED_SHA='<sha>' CRON_SECRET='<secret>' bash phase8G-deploy.sh`
   (backup T0 → migration additive idempotente ×2 → garde FTS → swap sibling → `HPP_COMMIT=phase8G` + pm2 save → smoke 11 points → sceau QR avant/après → résumé rollback)
4. Vérifs direction : health `phase8G` · `/gestion/emails` · ⌘K · commentaires note · cron `emailsPending` · FTS5 `{source:'fts5'}` · PDF immuable
