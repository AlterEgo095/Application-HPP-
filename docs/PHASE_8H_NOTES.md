# PHASE 8H — NOTES (8H-0 → 8H-3)

> **Statut : 8H-3 livré — bundle combiné 8G-4 + 8D + 8H prêt, en attente `VPS_PASS`.**
> Baseline non-régression : **589 Vitest + 61 Playwright** (0 régression).
> QR scellé `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` intact.
> Cron daily OK (INC-12 préservé) · `db push` jamais exécuté (INC-8B-0).

---

## 1. Livrables 8H-0 (restauration déterministe) — commit `e1b88c24`

- Restauration complète depuis l'artefact scellé 8H-0 : **46 fichiers src**, 5 migrations SQL
  versionnées, 6 fichiers de tests unitaires (118 tests), 4 specs e2e (15 tests), DB 47 tables,
  FTS 135 lignes, `integrity_check: ok`.
- INC-8H-1 (perte FS récidivante) : contenu récupéré depuis le tarball de sécurité et re-commité.

## 2. Livrables 8H-1 (Offline étendu) — commit `e1b88c24`

- 3 nouvelles mutations offline (consent accept/refuse-all, containers/groups, templates) via
  `enqueueMutation` (`src/lib/hpp-offline.ts`).
- 5 clés TTL de cache offline ajoutées (containers, groups, templates, consents, mass messages).
- Fix ScrollArea consent (draggable → fuite du geste de scroll) · 16 Vitest + 3 specs e2e.

## 3. Livrables 8H-2 (Calendrier in-app + INC-8H-3) — commit `e1b88c24`

- **Modèle** : `MassMessage.meetingAt` (additive) — `deploy-vps/phase8H-migration.sql`
  (idempotente ×2 via runner, garde `pragma_table_info` + garde FTS).
- **Service** `src/lib/hpp-calendar.ts` — `getCalendarEvents(from, to, userId, role)` :
  FollowUp (dueAt ∈ [from,to], status ≠ CANCELLED) + MassMessage (meetingAt ∈ [from,to],
  category=MEETING, tout le staff) ; RBAC ADMIN global / COMMERCIAL+OPERATIONS scopés
  assigneeId ; tri date ASC puis type ; 0 PII (clientId seulement).
- **API** `GET /api/gestion/calendar` — withGestion staff, zod ISO strict, range ≤ 90 j
  (400 RANGE_TOO_LARGE), bucket `gestion-calendar` 30/min/user, lecture sans audit.
- **UI** `/gestion/calendar` — `CalendarView` lazy `dynamic ssr:false` (hors bundle initial),
  liste groupée par jour (Aujourd'hui / Demain / Cette semaine / Ce mois), filtres
  (`CalendarFilterSheet`), navigation Aujourd'hui/7j/30j, empty state, PullToRefresh,
  carte « Calendrier » sur `/gestion/more`.
- **INC-8H-3 (bug latent 8D)** : revenus IA figés à 0 (comparaison SQLite INTEGER vs TEXT)
  — fix 2 couches dans `buildAssistantContext` (params epoch ms INTEGER + `Number(r.month)`
  pour le BigInt du CASE) ; overdue invoices pareil ; 3 tests de régression dédiés.

## 4. Livrables 8H-3 (polish + bundle combiné) — commit présent

### 4.1 Polish (8H-3.a)

- **OfflineBanner** : monté au niveau des 2 layouts (`src/app/gestion/layout.tsx`,
  `src/app/portail/layout.tsx`) → couverture totale des pages à cache offline
  (`/gestion/clients`, `/gestion/shipments`, `/gestion/more/templates`, toutes les pages
  `/portail/*` : notifications, consent, messages, invoices, quotes, shipments…).
  NB : les routes `/portail/containers`, `/portail/groups`, `/gestion/more/text-templates`
  citées au prompt n'existent pas dans ce codebase — les pages réelles à cache offline
  sont toutes couvertes par les layouts.
- **Toast « Synchronisé (N) »** au retour réseau : vérifié (`hpp-offline.ts` — replay queue
  + `toast.success('Synchronisé (N)')` si synced > 0).
- **Badge « ⏳ N en attente de sync »** : vérifié (`offline-banner.tsx`, compteur queue).

### 4.2 Bundle combiné (8H-3.b)

- Build production frais : `HPP_DIST_DIR=.next-prod npx next build` — **EXIT 0**
  (typescript ignoreBuildErrors=false respecté, Turbopack Next 16.1.3).
- Assemblage standalone **whitelist pattern 8D/8G** : `server.js` · `package.json` ·
  `.next-prod/` (build serveur + static + **stub Prisma `@prisma/client-2c3a283f134fdcb6`**
  requis par les chunks Turbopack) · `node_modules/` tracé · `public/` · `src/` ·
  **extension 8H** : `deploy-vps/` (6 SQL + script deploy + sceau PDF) +
  `scripts/apply-phase8-migrations.ts` (bundle auto-suffisant).
- Script `deploy-vps/phase8H-build.sh` (build + assemblage + SECRET-SCAN + tarball + sha256,
  `--skip-build` supporté).
- **Tarball** : `dist/hpp-phase8H-20261226T222656Z-standalone.tar.gz` (86 MB)
  sha256 `2b201afdaa401194e789bf8071f5a230ceaa9c9f33b0ff3a936034a65f5564af`.
- SECRET-SCAN : 0 `.env` / 0 `*.db` dans l'artefact (vérifié en script + manuel).

### 4.3 INC découvert par le rehearsal 8H — lru-cache non tracé (latent 8D)

- **Symptôme** : staging rehearsal → `POST /api/cron/daily` 500 — `Failed to load external
  module jsdom-4cccfac9827ebcfe: Cannot find module …/lru-cache/dist/esm/node/index.min.js`.
- **Chaîne** : cron → `hpp-mailer.ts`/`hpp-notes-collab.ts` → `isomorphic-dompurify` →
  `jsdom` → `lru-cache ^11.6.0` (parser CSS) — le tracé Turbopack inclut jsdom complet et
  tous ses deps **sauf** `lru-cache` (partiel : dist + package.json sans index.js/min.js).
- **Fix** : `next.config.ts` `outputFileTracingIncludes['/api/**/*']` étendu (nodemailer +
  lru-cache + jsdom + isomorphic-dompurify + dompurify). Rebuild + ré-assemblage.
- **Leçon** : le rehearsal 8D n'exerçait pas le cron → INC latent dans le bundle 8D ; le
  rehearsal 8H l'a détecté AVANT tout déploiement — valeur du staging rehearsal prouvée.

### 4.4 Smoke 20 points (8H-3.c) — script `deploy-vps/phase8G8D8H-deploy.sh`

Script VPS complet : pré-vol (sha256 artefact · disque ≥ 5 GB · health `phase8B` · sceau QR
avant) → backup T0 (DB `.backup` WAL-consistent + snapshot standalone 8B + comptages
référence) → migrations guardées ordre exact (8C → 8G ×2 → 8D ×2 → 8D-cols → 8D2 → 8H ;
garde FTS à chaque passe + garde pragma + integrity_check) → swap sibling standalone +
`HPP_COMMIT=phase8H` + pm2 save → **smoke 20 points** → sceau QR après (sha256 + 0 restart
hpp-qr + service 200) → error.log 0 nouvelle ligne. Toute gate échouée = ABORT + rollback
automatique (DB backup + standalone 8B restaurés + pm2 relancé sur `phase8B`).

Les 20 points (définis dans le script, exécutés en staging rehearsal autant que possible) :

| # | Point | Rehearsal 8H |
|---|-------|--------------|
| 1 | health `{"commit":"phase8H"}` | ✅ |
| 2 | `/` → 200 | ✅ |
| 3 | `/login` → 200 | ✅ |
| 4 | `/sw.js` → 200 | ✅ |
| 5 | `/gestion/emails` (8G) — anon 307 / staff 200 | ✅ (les 2) |
| 6 | ⌘K palette → recherche (8G) — API search 200 + groups | ✅ |
| 7 | Notes collaboratives → commentaire OK (8G) | ⚠️ API vérifiée (création/suppression au deploy) |
| 8 | `/portail/profile/consent` (8D-1) — anon 307 / client 200 | ✅ (anon ; client au deploy) |
| 9 | `/portail/profile` « Données collectées » (8D-2) | ⚠️ au deploy (creds client) |
| 10 | `/gestion/assistant` ADMIN+COMMERCIAL (8D-3) | ✅ anon guard + RBAC API |
| 11 | AI chat ADMIN 200 · OPERATIONS 403 | ✅ (COMMERCIAL 200 réel + OPERATIONS 403) |
| 12 | Consentement → device info collecté (8D-1+2) | ⚠️ au deploy (creds client) |
| 13 | Révocation → purge (8D-1) | ⚠️ au deploy (creds client) |
| 14 | `/gestion/calendar` (8H-2) — anon 307 / staff 200 | ✅ (les 2) |
| 15 | Calendrier → événements FollowUp visibles | ✅ (API events JSON) |
| 16 | Cron daily `ok:true` + emailsPending + dormant + consentsPurged | ✅ après fix lru-cache |
| 17 | FTS5 — table + MATCH requêtable + garde comptage | ✅ (167 lignes) |
| 18 | PDF immuable facture Phase 3 (byte-identique) | ✅ sha256 = sceau |
| 19 | QR scellé intact + hpp-qr 0 restart + service 200 | ✅ (local : DB rehearsal) |
| 20 | Logs PM2 0 nouvelle erreur | ⚠️ mécanique VPS (comptage avant/après) |

Corrections de check découvertes en rehearsal : le chat assistant attend `{message}`
(schéma zod `message` + `history?`, PAS `{messages:[…]}`) — script corrigé.

### 4.5 Staging rehearsal standalone (8H-3.d)

- Boot standalone assemblé, port **3009**, DB copiée (`VACUUM INTO`, WAL-consistent,
  `integrity ok`), `HPP_COMMIT=phase8H`, secrets injectés sans logging.
- Résultats : health `phase8H` ✓ · pages publiques 200 ✓ · guards RBAC (307 pages staff/
  portail anon · 401 APIs anon) ✓ · logins staff TOTP fixes de test ✓ · calendar page+API ✓ ·
  **AssistantChat réel** (COMMERCIAL → réponse LLM `fallbackUsed:false, iaAvailable:true` ;
  OPERATIONS → 403) ✓ · FTS5 ✓ · PDF ✓ · cron daily ✓ (après fix lru-cache).
- Staging arrêté après validation.

### 4.6 Documentation (8H-3.e)

- `docs/PHASE_8H_NOTES.md` (ce document) · `docs/DECISIONS_LOG.md` (D-P8H-1..6) ·
  `docs/INCIDENTS.md` (INC-8H-1/2/3 + INC-8H-4 lru-cache) · `docs/GOVERNANCE.md` (créé).

## 5. Métriques

| Métrique | Valeur |
|----------|--------|
| Vitest | **589/589** (baseline 589 — 0 régression) |
| Playwright | **61/61 en 7 sous-lots** serveur frais (9+7+1+9+10+10+15 — mitigation INC-8H-2 renforcée, INC-8H-5b) |
| Lint | 0 erreur |
| Bundle client (somme chunks gzip, méthode 8F) | 967 KB (8D : 962 → **delta +5 KB ≤ +15 KB**) |
| static total | 3.3 MB |
| Tarball standalone 8H | 88 MB · sha256 `74c09b1a…86e928bc` (artefact final rehearsal-vert `hpp-phase8H-20261226T223622Z`) |
| DB rehearsal | integrity ok · FTS 167 lignes · 47 tables |
| Dépendances npm ajoutées 8H | **0** |

## 6. Rollback (procédure prête)

1. Restaurer la DB : `sqlite3 /opt/HPP-APP/db/custom.db ".backup"` source =
   `/opt/backups/hpp/custom.db-pre-phase8G8D8H-<ts>` (`.restore`).
2. Restaurer le standalone 8B : `/opt/HPP-APP/standalone-pre8H-<ts>` (conservé par le
   script) ou le snapshot `/opt/backups/hpp/hpp-standalone-pre8G8D8H-<ts>.tar.gz`.
3. `HPP_COMMIT=phase8B pm2 restart hpp-app --update-env && pm2 save`.
4. Vérifier health `phase8B` + sceau QR + error.log.
5. Tarball de sécurité local : `backups/hpp-8H2-safety-20261226T213959Z.tar.gz` (10.3 MB)
   + `backups/hpp-8H3-safety-<ts>.tar.gz` (état 8H-3).

## 7. Incidents 8H (détails dans INCIDENTS.md)

- **INC-8H-1** (perte FS récidivante) → mitigation : commits intermédiaires après chaque
  sous-phase (en place : e1b88c24, 67c4fdcd, commit 8H-3).
- **INC-8H-2** (OOM suite e2e / build) → mitigation : 2 lots e2e + dev server arrêté pendant
  le build (OOM 137 constaté et contourné en 8H-3).
- **INC-8H-3** (revenus IA figés à 0) → résolu 8H-2 (2 couches + sweep SQL, tests dédiés).
- **INC-8H-4** (lru-cache non tracé → cron 500 standalone) → découvert rehearsal 8H-3,
  résolu (tracing includes étendus + rebuild).

## 8. En attente

- `VPS_PASS` → déploiement combiné 8G-4 + 8D + 8H via `deploy-vps/phase8G8D8H-deploy.sh`
  (creds env : `CRON_SECRET` obligatoire ; `ADMIN_EMAIL/PASS/TOTP`, `STAFF_EMAIL/PASS`,
  `OPS_EMAIL/PASS`, `CLIENT_EMAIL/PASS` pour smoke 20/20 complet — jamais loggés).
- Smoke 20/20 → **GO PRODUCTION FINALE** → upload assets §1.2 (signature, logos, NIF/RCCM,
  template facture).
