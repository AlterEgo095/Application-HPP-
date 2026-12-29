# PHASE 8G AUDIT — Email in-app + ⌘K global search + Notes collaboratives

Date : 2026-01-26 · Audit réalisé avant toute ligne de code (§2 du brief 8G)
Décisions ratifiées : D-P8G-1..6 = A (sauf D-P8G-5 = B, calendrier reporté 8H)

---

## 1. Baseline (avant 8G)

| Métrique | Valeur mesurée | Source |
|---|---|---|
| Vitest | **562/562 passed** (35 fichiers) | `bun run test` exécuté avant toute modif 8G — 30.47 s |
| Playwright | **58** `test()` (20 fichiers spec) | comptage `tests-e2e/*.spec.ts` |
| FTS5 | `clients_fts` actif (8F) + `sanitizeFtsQuery` + fallback LIKE + `source: 'fts5' \| 'like'` | `src/lib/hpp-fts.ts` |
| Notifications | ~22 types existants (QUOTE_SENT, INVOICE_ISSUED, MESSAGE_NEW, GROUP_CLOSED, CLAIM_NEW…) | inventaire `src/lib` + `src/app/api` |
| AuditLog | `action` libre (viewer = facettes dynamiques, **aucune whitelist stricte**) → nouvelles actions sans collision | `hpp-audit-viewer.ts` §facettes |
| PDFs | `Quote.pdfPath` figé à SENT · `Invoice.pdfPath` figé à ISSUED — **jamais régénérés** | `quotes/[id]/pdf/route.ts`, `hpp-invoice-service` |
| Rate limit | `RateLimiterMemory` buckets nommés (`mass-message` 5/min, `ai-assistant` 10/min…) | `hpp-rate-limit.ts` |
| RBAC | `withGestion(roles)` / `withClientScope()` / `withAnySession()` | `hpp-rbac.ts` |
| Push | `notify()` → IN_APP + EMAIL queue + Web Push fire-and-forget ; `sw.js` traite déjà payload générique `{title, body, url, tag}` → **0 modification sw.js requise** | `hpp-notify.ts`, `public/sw.js` |
| Sanitization HTML | `sanitizeTemplateHtml` / `sanitizeRichText` (DOMPurify serveur, whitelist, cap 4000) — réutilisable pour email body | `hpp-document-templates.ts` |
| UI | `cmdk` déjà installé (`ui/command.tsx`) · TipTap lazy (`rich-text-editor-lazy.tsx`) · BottomSheet (vaul) | composants |
| SMTP | `hpp-mailer.ts` **N'EXISTE PAS** (retiré périmètre 8C) · `nodemailer` **ABSENT** de package.json → installation requise (JS pur, serveur-only) | audit |
| Cron daily | pattern non-bloquant try/catch (INC-12) — `groupAutoArchived` | `api/cron/daily/route.ts` |
| Migration | **`prisma db push` INTERDIT** (INC-8B-0) → SQL versionné + runner tsx (pattern 8F), DB test séparée `db/test-custom.db` | `deploy-vps/phase8F-migration.sql` |

---

## 2. Cartographie ciblée

| Section | État relevé | Décision 8G |
|---|---|---|
| SMTP / `hpp-mailer.ts` | Absent. Env vars : `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | Créer `src/lib/hpp-mailer.ts` ; `smtpConfigured() = !!SMTP_HOST` ; mode dormant (D-P8G-1=A) |
| `EmailLog` | N'existe pas | Modèle additif §3 du brief (3 index : status+createdAt, sentBy, to) |
| File EMAIL existante | `Notification.channel='EMAIL'` + `deliveryStatus=PENDING` (D3/8C) = file de **notifications**, distincte d'un envoi composé | 2 mécanismes séparés — EmailLog ne remplace pas la file D3 (0 régression) |
| FTS5 | `clients_fts` (name/email/phone/company) + triggers + backfill 8F | Réutilisé tel quel par `hpp-search` (D-P8G-2=A) ; autres entités = LIKE Prisma indexé |
| `ClientNote` | Soft-delete `archivedAt`, aucune relation commentaire | + `comments NoteComment[]` (additif) + triggers touch `lastActivityAt` (pattern 8F, cohérent activité) |
| Notifications | `notify({userId, type, title, body, meta})` gère in-app + push + `meta.url` | Ajout types `NOTE_MENTION` + `NOTE_COMMENT` — **0 collision** (inventaire vérifié) |
| AuditLog | `action` String libre, viewer facettes dynamiques | Ajout `EMAIL_LOGGED` / `EMAIL_SENT` / `EMAIL_FAILED` / `EMAIL_RETRY` / `NOTE_COMMENT_CREATED` / `NOTE_COMMENT_DELETED` / `NOTE_MENTION_NOTIFIED` — **0 collision**, metadata only (jamais le body) |
| PDF attachments | Devis/facture = PDFs **figés sur disque** (`pdfPath`) | Attachments = lecture des PDFs figés (`uploadsRoot` + anti-traversal) + Documents existants (pipeline ClamAV 8A). **Aucune régénération** (immuabilité D-P3-4 respectée) |
| RBAC search | Matrice §4.1 vs règle non négociable §7 | **Strict le plus dur** : ADMIN = tout · COMMERCIAL = clients/quotes/invoices/orders/shipments/claims/messages (**sans staff**) · OPERATIONS = clients/quotes/invoices/orders/shipments/staff (**sans claims/messages**) |
| UI patterns | `cmdk` prêt · BottomSheet vaul · TipTap lazy · AppHeader générique | CommandPalette montée dans `gestion/layout.tsx` (lazy) + trigger loupe dans `AppHeader` (event `hpp:open-palette`) + ⌘K/Ctrl+K |
| Bundle | TipTap déjà lazy ; CommandPalette + EmailComposer = `dynamic()` ssr:false | Chunk on-demand — aucun ajout au bundle initial |
| localStorage | Interdit PII | Historique 5 dernières **requêtes de recherche** uniquement (mots tapés par l'utilisateur, cap 100 chars) — jamais de résultats/IDs/emails — fonctionnalité demandée §4.3, risque résiduel faible documenté |

---

## 3. Analyse d'impact

| Fichier | Impact | Nature |
|---|---|---|
| `prisma/schema.prisma` | + `EmailLog`, `NoteComment`, `NoteReaction`, relations User/ClientNote | Additif pur (0 colonne modifiée, 0 suppression) |
| `deploy-vps/phase8G-migration.sql` | Nouveau — CREATE TABLE IF NOT EXISTS ×3 + index + triggers touch additifs | Additif, idempotent ×2, **aucun DROP** (garde FTS : clients_fts intouché) |
| `scripts/apply-phase8G-migration.ts` | Nouveau — runner pattern 8F (marqueurs `-- -->`) | Nouveau |
| `src/lib/hpp-mailer.ts` | Nouveau — smtpConfigured / createEmailLog / sendEmailLog / retryPendingEmails / renderTemplate / resolveAttachments | Nouveau (dormant par défaut) |
| `src/lib/hpp-search.ts` | Nouveau — globalSearch(query, {role, limit, categories}) | Nouveau |
| `src/lib/hpp-notes-collab.ts` | Nouveau — parseMentions / createComment / listComments / addReaction / removeReaction | Nouveau |
| `src/lib/hpp-rate-limit.ts` | + buckets `gestion-email` 10/min · `gestion-search` 20/min · `gestion-note-comment` 30/min | Additif |
| `src/lib/hpp-notify.ts` | 0 modification (types libres) | — |
| `src/lib/hpp-notes.ts` | NOTE_SELECT + `_count.comments` | Additif (count) |
| `src/lib/hpp-fts.ts` | Réutilisé — 0 modification | — |
| `src/app/api/cron/daily/route.ts` | + retryPendingEmails() **non-bloquant** try/catch + champ `emailsPending` | Additif (INC-12 préservé) |
| `src/components/hpp/app-header.tsx` | + bouton loupe (dispatch event) | Additif |
| `src/app/gestion/layout.tsx` | + `<CommandPalette />` lazy | Additif |
| `src/components/hpp/note-card.tsx` | + bouton « Commentaires (N) » | Additif |
| `public/sw.js` | **0 modification** — payload générique déjà traité | — |
| Bundle | CommandPalette + EmailComposer + MentionInput = dynamic() ssr:false | Lazy obligatoire |
| `package.json` | + `nodemailer` + `@types/nodemailer` (JS pur, serveur-only, import dynamique dans sendEmailLog) | Dépendance non native, non bloquante |

---

## 4. Risques identifiés (relevés + mitigations)

| Risque | Prob. | Impact | Mitigation |
|---|---|---|---|
| SMTP B-3 toujours pending | 100% | Faible | D-P8G-1=A : EmailLog PENDING + badge visible « SMTP non configuré » + retry cron daily (D-P8G-6=A) |
| `prisma db push` droppe FTS5 | **0%** (interdit) | Critique | INVARIANT : SQL versionné uniquement + runner garde (aucun DROP) + `prisma generate` seul (ne touche pas la DB) |
| Search lente > 200 ms | Moyen | Moyen | FTS5 clients + 6 requêtes LIKE parallèles (Promise.all), limit 5/cat, index existants (`reference` UNIQUE, clientId, status) |
| Notes collab PII leak | Faible | Critique | Notes = staff-only (déjà le cas), `withGestion` sur toutes les routes commentaires, audit metadata |
| @mention spam | Moyen | Faible | Rate limit 30/min/user + mentions résolues côté serveur uniquement + notification 1 par mention |
| Email sans action utilisateur | Faible | Critique | Modal confirmation obligatoire + audit `EMAIL_SENT`/`EMAIL_FAILED` (metadata only) + rate limit 10/min |
| Search cross-role leak | Faible | Critique | RBAC par catégorie dans le service (`visibleCategories(role)`) + test dédié |
| Bundle > 250 KB | Moyen | Moyen | dynamic() ssr:false sur les 3 nouveaux composants ; nodemailer serveur-only |
| Cron daily cassé (INC-12) | Faible | Critique | retry email enveloppé try/catch non-bloquant — réponse `ok:true` préservée |
| LIKE injection (%/_) | Faible | Faible | Escape `%`, `_`, `\` dans la query LIKE (pas de raw SQL LIKE) |
| Réaction dupliquée | Moyen | Faible | `@@unique([commentId, emoji, userId])` + upsert idempotent |
| Édition non autorisée | Faible | Faible | Auteur only, fenêtre 5 min ; suppression = auteur ou ADMIN ; soft-delete |
| jsdom bump | — | — | Rester 27.4.0 (override conservé) |

---

## 5. Ordre d'implémentation recommandé

1. **8G-1** Email composer (EmailLog + hpp-mailer + API + UI + tests) — 8 h
2. **8G-2** ⌘K global search (hpp-search + API + CommandPalette + tests) — 6 h
3. **8G-3** Notes collaboratives (NoteComment/NoteReaction + service + API + UI + tests) — 6 h
4. Cron daily enrichi (`emailsPending`) — 30 min
5. Migration SQL versionnée + runner + application DB dev + DB test — 1 h
6. Non-régression complète (Vitest 562+nouveaux · Playwright 58+nouveaux · lint · TSC) — 1 h
7. **8G-4** Déploiement prod (livrables : backup T0, migration idempotente ×2, smoke 11 points, QR intact)

Points à clarifier : aucun bloquant — les 6 décisions sont ratifiées. RBAC search tranché au strict (§7).

---

## 6. GO / NO-GO 8G

- [x] Conditions §1 remplies (baseline 562/58 mesurée, FTS5 actif, QR scellé hors périmètre, rollback prêt)
- [x] Décisions D-P8G-1..6 tranchées (= A, calendrier = B)
- [x] Audit validé — cartographie complète, 13 risques mitigés, 0 collision inventoriée
- [x] INVARIANT `db push` INTERDIT respecté (SQL versionné + runner)

**GO 8G-1 — Email composer.**
