# PHASE 8H AUDIT — Offline étendu + Calendrier + Bundle final combiné

Date : audit préalable obligatoire (aucune ligne de code écrite) · Périmètre : 8H-1 / 8H-2 / 8H-3 + bundle combiné 8G-4+8D+8H
Références : `PHASE_8D_NOTES.md` (incidents INC-8D2-1..6) · artefact scellé `dist/hpp-phase8D-20261225T140855Z-standalone.tar.gz` (sha256 `9a22811cd77d0c7897a1d10defa9cf06dd686c1aaa4e2fd59114f19de7145629`, 87 Mo)

---

## ⚠️ CONSTAT MAJEUR PRÉALABLE — INC-8H-1 : récidive de perte FS (à traiter AVANT 8H-1)

L'arbre courant a de nouveau perdu une partie du travail 8G/8D restauré lors de la session précédente
(même signature que INC-8D2-2). Mesures effectuées à l'instant, à froid :

| Élément | Annoncé fin 8D-4 | Constaté aujourd'hui | Écart |
|---|---|---|---|
| Vitest | 559/559 (36 fichiers) | **441/441 (30 fichiers)** — mesuré, tout vert | −6 fichiers tests (−118 tests) |
| Playwright | 51/51 | **non exécutable en l'état** (chromium réinstallé ✓ mais `.env` tronqué + DB dev dégradée → login 500) | specs e2e 8G (21/22/23 = 9 tests) + 6 tests 8D absents |
| Fichiers src 8G/8D | restaurés (8D) | **33 fichiers absents** (liste exacte ci-dessous) | l'arbre est repassé en état pré-8G/8D |
| `schema.prisma` | 44 modèles (8D) | **31 modèles** (pas de UserConsent, Container, MassMessage, TextTemplate, EmailLog, NoteComment, colonnes User 8D…) | schema pré-8B |
| Migrations SQL deploy-vps | phase8G + phase8D + phase8D-columns + phase8D2 | **absentes** (reste phase2 + phase8A) | le gate du script `phase8G8D-deploy.sh` échouerait ("migrations SQL absentes") |
| `.env` | HPP_AUTH_SECRET présent | **troué** (il ne reste que DATABASE_URL → `HPP_AUTH_SECRET manquante` au login, 500) | INC-8D2-2 récidivé |
| `eslint.config.mjs` | ignores artefacts (8D-4) | **ignores absents** → lint pollué par `dist/` (2025 erreurs fausses ; 0 erreur réelle dans src/ une fois ignores restaurés) | restauration 8D-4 perdue |
| DB dev `db/custom.db` | migrée 8D + FTS + seeds e2e (hpph.net) | **31 tables, sans FTS, sans tables 8G/8D, seeds mauvais** (admin@hpp.dev — pas commercial@hpph.net) | à re-migrer + re-seeder |
| DB tests `db/test-custom.db` | 8D | **intacte — 50 tables** : FTS + UserConsent + Container/ContainerGroup/GroupMember + MassMessage/SavedRecipientList + TextTemplate/TextVersion + EmailLog + NoteComment/NoteReaction + CustomField* | ✅ précieuse (DDL de référence) |
| TSC | 0 | **0 erreur dans src/** (les 83 erreurs affichées viennent uniquement du snapshot `dist/hpp8D-root…/src` qui référence le schema 8D pas encore restauré) | ✅ arbre propre |
| Prod QR scellé | intacte | prod non touchée (`commit: phase8B`) — aucun accès prod durant cet audit | ✅ |

**Bonne nouvelle décisive** : le snapshot source `dist/hpp8D-root-20261225T140855Z/` (extrait de l'artefact
scellé, sha256 vérifié) contient **l'intégralité du code 8G+8D perdu** — les 33 fichiers src exacts + le
`schema.prisma` 8D complet (44 modèles, extractible du tarball via `node_modules/.prisma/client/schema.prisma`).
La restauration est donc **déterministe et vérifiable**, pas une ré-écriture.

### Les 33 fichiers src à restaurer depuis `dist/hpp8D-root-20261225T140855Z/`

```
src/lib/hpp-ai-assistant.ts        src/app/api/gestion/assistant/chat/route.ts
src/lib/hpp-consent.ts             src/app/api/gestion/emails/[id]/retry/route.ts
src/lib/hpp-containers.ts          src/app/api/gestion/emails/log/route.ts
src/lib/hpp-mailer.ts              src/app/api/gestion/emails/send/route.ts
src/lib/hpp-note-emojis.ts         src/app/api/gestion/notes/[id]/comments/route.ts
src/lib/hpp-notes-collab.ts        src/app/api/gestion/notes/comments/[commentId]/route.ts
src/lib/hpp-search.ts              src/app/api/gestion/notes/comments/[commentId]/reactions/route.ts
src/lib/hpp-tracking.ts            src/app/api/gestion/notes/comments/[commentId]/reactions/[emoji]/route.ts
src/app/gestion/assistant/page.tsx src/app/api/gestion/search/route.ts
src/app/gestion/emails/page.tsx    src/app/api/portail/profile/consent/route.ts
src/app/portail/profile/consent/page.tsx            src/app/api/portail/profile/consent/[type]/route.ts
src/components/hpp/assistant/assistant-chat.tsx     src/app/api/portail/profile/consent/accept-all/route.ts
src/components/hpp/assistant/assistant-header-action.tsx  src/app/api/portail/profile/consent/refuse-all/route.ts
src/components/hpp/command-palette.tsx              src/app/api/portail/profile/data/route.ts
src/components/hpp/command-palette-lazy.tsx         src/app/api/portail/profile/location/route.ts
src/components/hpp/email/email-composer.tsx
src/components/hpp/note-comments.tsx
src/hooks/use-geolocation-consent.ts
```
(+ `schema.prisma` 8D depuis le tarball, ignores ESLint, `.env` HPP_AUTH_SECRET, cron daily 8G/8D déjà
présents dans le snapshot `src/app/api/cron/daily/route.ts`).

### Ce qui est perdu SANS récupération possible (à re-reconstruire, spécifications complètes dans les notes)

| Élément perdu | Référence de reconstruction | Volume |
|---|---|---|
| 6 fichiers tests Vitest (8G : email-8g 26 · search-8g 14 · notes-collab-8g 23 ; 8D : consent ~20 · tracking-8d2 22 · ai-assistant-8d3 13) | `PHASE_8D_NOTES.md` §1/§3 (spécifications détaillées) | 6 fichiers / 118 tests |
| 3 specs e2e 8G (21 emails / 22 search / 23 notes-collab = 9 tests) + 6 tests e2e 8D (consent wizard + assistant RBAC) | idem | 15 tests |
| 4 migrations SQL (`phase8G-migration.sql` : tables 8G + pré-requis 8F triggers ×10 + 7 index + 2 triggers note_8g · `phase8D-migration.sql` : UserConsent · `phase8D-columns.sql` : Client.lastActivityAt + User×6 · `phase8D2-migration.sql` : analytics×2) + runners TS | DDL **exact** lisible dans `db/test-custom.db` (sqlite_master) + script `phase8G8D-deploy.sh` §2a + schema 8D | 4 SQL + runners |
| DB dev (custom.db) : migrations ×2 + FTS recréée + backfill + seeds `prisma/seed.ts` + `seed_b.mjs` | procédure INC-8D2-1 (identique) | environnement |

### ⇒ Prérequis « 8H-0 — Restauration » (NOUVEAU, ~3-4h) avant toute ligne 8H

1. Restaurer les 33 fichiers src depuis `dist/hpp8D-root-20261225T140855Z/` (octets exacts de l'artefact scellé) + `schema.prisma` 8D depuis le tarball + `regenerate prisma client`.
2. Restaurer ignores ESLint (8D-4) + `HPP_AUTH_SECRET` dev dans `.env` + réinstaller Chromium (déjà fait pendant l'audit : ✓).
3. Re-reconstruire les 4 migrations SQL (DDL depuis `test-custom.db`) + runners idempotents ×2 (garde FTS + garde `pragma_table_info`).
4. Re-écrire les 6 fichiers tests Vitest (118) + 3 specs e2e + 6 tests 8D selon les specs des notes 8D.
5. Re-migrer la DB dev (migrations versionnées ×2, JAMAIS `db push`) + FTS recréée/backfill + seeds hpph.net.
6. **Gate 8H-0 : 559/559 Vitest + 51/51 Playwright + TSC 0 + lint src 0** — la baseline annoncée est alors **rétablie et prouvée**, et 8H démarre sur des bases non ambiguës.

Sans 8H-0, la règle « baseline 559/51 MUST rester verte » est **invérifiable** (l'état réel est 441/…).

---

## 1. Baseline (avant 8H — mesurée aujourd'hui)

- Vitest : **441/441** (30 fichiers, 27,7 s) — tout vert · cible après 8H-0 : 559
- Playwright : bloqué aujourd'hui par l'environnement (voir INC-8H-1) · specs 01-11 présentes (36 tests attendus) · cible après 8H-0 : 51
- TSC : 0 erreur src (83 erreurs = snapshot dist non restauré, disparaissent après restauration schema)
- Lint : non mesurable tant que les ignores 8D-4 ne sont pas restaurés (faux positifs dist/)
- Bundle (dernière mesure 8D, méthode 8F « somme chunks client gzip ») : **≈ 962 KB** (enveloppe 8G = 983 KB) · static total 3,6 Mo · AssistantChat/tracking/palette/composer 100 % `dynamic ssr:false`
- Cache IndexedDB existant : **8 entités TTL** (voir §2.1) + queue mutations 5 types
- INC-8D2-1..6 : documentés dans `PHASE_8D_NOTES.md` · nouveau : **INC-8H-1** (récidive, ce document)

## 2. Cartographie ciblée

| Section | État réel constaté |
|---|---|
| **`hpp-offline.ts`** | Complet et solide (6.5, D19) : `cachedFetch` network-first + fallback IndexedDB (`hpp-cache`), `CACHE_TTL` 8 clés (portail-shipments-list/detail 1h · quotes/invoices 30 min · messages 15 min · notifications 5 min · gestion-shipments 30 min), `enqueueMutation` (5 types : notification-read, notification-read-all, message-reply, shipment-transition, claim-create), `replayQueue` (backoff 3/10/30/60 s, MAX_RETRIES 5, 409 → last-write-wins serveur + audit `OFFLINE_CONFLICT` via `/api/offline/conflicts`, 429/5xx → backoff, 4xx → échec définitif), `initOfflineQueue` (replay boot + event online), listeners + badge, toasts « Action enregistrée ⏳ » et « Synchronisé (N) » **déjà existants**. Abstraction `QueueStore` injectable → testable Node. |
| **`<OfflineBanner />`** | `src/components/hpp/offline-banner.tsx` — déjà câblé dans `gestion/layout.tsx` ET `portail/layout.tsx` : bandeau offline, « Reconnecté — synchronisation… », badge « ⏳ N en attente de sync ». **L'essentiel du 8H-3 polish est déjà en place** ; il restera la vérification de cohérence sur les nouvelles pages. |
| **Cache TTL existant** | Câblé via `cachedFetch` sur : portail/shipments (liste+ détail), portail/quotes, portail/invoices, portail/messages (liste+thread), portail/notifications, gestion/shipments. Gestion clients liste a un cache séparé `hpp-offline-cache.ts`. **Pages existantes SANS cache** : portail/orders, portail/documents, portail/payments, portail/claims, portail/home ; gestion/orders, gestion/invoices, gestion/quotes, gestion/followups, gestion/messages, gestion/notifications, gestion/claims, gestion/documents, gestion/emails (8G), gestion/more/templates. |
| **`FollowUp`** | Modèle présent : `dueAt DateTime` **NOT NULL** (pas de « sans date » possible sans migration — hors périmètre), `status PENDING|DONE|CANCELLED`, `assigneeId`, indexes `[dueAt]` et `[assigneeId, status]`. UI `/gestion/followups` + API existantes. Service `hpp-followup.ts` + cron `notifyOverdueFollowUps`. |
| **`MassMessage` MEETING** | Modèle **présent dans le schema 8D** (restauré) : `category ANNOUNCEMENT|MEETING|INFO|ALERT`, `sentAt`, référence MSG-YYYY-NNNN, `@@index([category, createdAt])`. **Mais aucun champ date de réunion** → migration additive `meetingAt DateTime?` nécessaire (garde `pragma_table_info`). **AUCUNE UI/API de création 8C dans l'arbre ni dans l'artefact 8D** (fonctionnalité 8C perdue, non restaurée — cf. PHASE_8D_NOTES §6.2 pour l'équivalent containers). Conséquence : la source « MassMessage MEETING » du calendrier sera **vide tant que 8C n'est pas reconstruite** — le calendrier doit être conçu pour l'absorber (lib + migration + rendu) sans promettre des données. |
| **`/gestion/more`** | Cartes présentes : my-clients, followups, tags, shipments, quotes, scan, orders, invoices, payments, documents, claims, messages + section admin (users, audit, settings, templates, system, reports). **Pas de cartes Assistant IA / Calendrier** (Assistant restauré en 8H-0, Calendrier = 8H-2). |
| **Recharts** | `recharts ^2.15.4` présent ; utilisé par `dashboard-chart.tsx` + `/gestion/reports`. Décision : **calendrier en vue liste custom mobile-first (pas de grille Recharts)** — conforme à la spec 8H-2, 0 nouvelle dep, bundle minimal. |
| **Bundle actuel** | Méthode de mesure historique 8F/8G/8D = somme des chunks client gzip ≈ **962 KB**. La contrainte « ≤ 250 KB gzip » du prompt ne peut s'entendre que comme **JS initial chargé par page** (CalendarView et Assistant 100 % `dynamic ssr:false`, hors initial load). Proposition : critère mesurable = **delta bundle 8H ≤ +15 KB gzip hors initial** + CalendarView absent de l'initial load — sinon le critère 250 KB est intenable sans réécriture globale (faux invarant). |
| **Devices réels** | `docs/DEVICES_REAL_TEST.md` + LIGHTHOUSE_REPORT existent ; tests iPhone/Android prévus en fin de 8H-3 (fallbacks offline déjà exercés par specs e2e 05 offline-isolation). |
| **Rate limits** | `hpp-rate-limit.ts` : buckets 6.5 + 8G restaurés (gestion-email 10 · gestion-search 20 · gestion-comment 30) + 8D (profile-tracking 10 · ai-assistant 10). Calendrier : nouveau bucket `gestion-calendar` 30/min/user. |

## 3. Analyse d'impact

| Fichier | Impact | Mitigation |
|---|---|---|
| `hpp-offline.ts` | **Additif** : nouveaux types de mutation (CONSENT_GRANT, CONSENT_REVOKE, WHATSAPP_UPDATE) + nouvelles clés TTL | Patterns 6.5 réutilisés tels quels ; `MutationType` étendu sans casser les 5 existants |
| Pages cachées 8H-1 | Câblage `cachedFetch` sur pages **réellement existantes** sans cache (portail orders/documents/payments ; gestion followups/orders/invoices/quotes/messages/notifications ; consent 24h ; templates 1h) | Aucune collision : les 8 clés existantes conservées, nouvelles clés ajoutées |
| Endpoints listés au GO prompt **inexistants** (`groups/[id]/confirm-deposit`, `messages-bulk/send`, `containers/[id]/transition`) | Hors périmètre réel — ne peuvent pas être « câblés » | **Écart documenté** : queue limitée aux endpoints existants (consent grant/revoke + WhatsApp PATCH) ; les autres seront câblés le jour où 8B/8C UI sera reconstruite |
| `MassMessage` | Champ `meetingAt DateTime?` — migration additive `phase8H-migration.sql` (garde pragma + FTS ×2) | Migration additive pure, idempotente ; prod phase8B : la table MassMessage n'existe PAS encore en prod (8C jamais déployée) → **la migration 8H dépend de phase8C/8B DDL** : le bundle combiné doit inclure les DDL 8B/8C manquants ou ne déployer `meetingAt` que si la table existe (garde) |
| `FollowUp` | Aucune modification (dueAt NOT NULL) | Groupe « sans date » supprimé du scope (impossible sans migration destructive-lite) |
| `<CalendarView />` | Nouveau composant, **lazy-loaded `dynamic ssr:false`** | Vue liste custom mobile-first ; Recharts non utilisé |
| `/gestion/calendar` | Nouvelle page + API GET | Aucune collision de route |
| `next.config.ts` | Aucun changement (Permissions-Policy geolocation=(self) déjà en 8D) | — |
| Cron daily | Importe déjà hpp-containers (auto-archive) + purge consents après 8H-0 ; 8H n'y touche pas (TextVersion purge 8E déjà géré) | Smoke e2e 11-2 « Forcer le cron » reste le garde-fou |

## 4. Risques identifiés

| Risque | Probabilité | Impact | Mitigation |
|---|---|---|---|
| **Récidive perte FS en cours de 8H** (INC-8D2-2 + INC-8H-1 = 2 occurrences) | **Haute** | Critique | **Commit git intermédiaire immédiatement après 8H-0** (première fois que l'arbre est complet) + tarball local `hpp-8H0-safety` + restauration depuis artefact documentée pas-à-pas |
| Cache IndexedDB stale après mutation | Moyen | Moyen | TTL par entité (30 min/1h/24h) + invalidation locale à l'enqueue |
| Queue perdue au reload | Faible | Critique | IndexedDB durable (déjà) + tests replay |
| Conflit mutations offline vs serveur | Moyen | Moyen | Last-write-wins + audit `OFFLINE_CONFLICT` (déjà en place, réutilisé tel quel) |
| Bundle > limite | Moyen | Moyen | CalendarView lazy ; critère delta mesuré (cf. §2 Bundle) |
| Calendrier MEETING vide (8C absente) | **Certaine** (aujourd'hui) | Faible | Lib + migration `meetingAt` prêtes ; UI empty state ; documentation écart |
| Migration 8H sur prod : table MassMessage absente (8C jamais déployée) | Moyenne | Critique | Migration `phase8H` avec garde `pragma_table_info('MassMessage')` → no-op propre si absente ; ou création complète 8B/8C DDL dans le bundle — décision à valider direction |
| PII en cache IndexedDB | Faible | Critique | Audit cache : lists agrégées côté serveur uniquement ; consent = décisions (pas de PII) ; test asserting |
| Cron daily cassé par migrations | Faible | Critique | Garde FTS à chaque étape + e2e 11-2 + smoke |
| Playwright OOM (4 Go RAM, INC-8D2-4) | Moyenne | Faible | `--disable-dev-shm-usage` (déjà) + workers 1 (déjà) |

## 5. Recommandations

1. **Ordre d'implémentation révisé** : **8H-0 restauration (nouveau, gate 559/51/TSC0/lint0)** → 8H-1 offline étendu (périmètre ajusté) → 8H-2 calendrier → 8H-3 polish + bundle combiné → attente VPS_PASS.
2. **Périmètre 8H-1 ajusté** aux modules réellement existants : cache lecture sur les pages listées §3 + queue sur consent (grant/revoke) + WhatsApp update ; les endpoints 8B/8C inexistants sont explicitement hors scope (câblables plus tard).
3. **Périmètre 8H-2 confirmé** : FollowUp (réel) + MassMessage MEETING (prêt via `meetingAt`, vide tant que 8C absente — écart assumé et documenté) ; groupe « sans date » supprimé (dueAt NOT NULL).
4. **Bundle** : critère proposé = CalendarView/Assistant hors initial load + delta 8H mesuré (méthode 8F) et reporté honnêtement — le chiffre absolu « ≤ 250 KB » n'est pas cohérent avec l'historique du projet (962 KB, méthode constante depuis 8F).
5. **Points à clarifier direction** : (a) validation du prérequis 8H-0 et du commit git intermédiaire ; (b) validation du critère bundle delta ; (c) déploiement : inclure les DDL 8B/8C manquants dans le bundle combiné ou garder les migrations gardées no-op si tables absentes.

## 6. GO / NO-GO 8H

- [x] Cartographie complétée (fichiers, endpoints, modèles, configs réellement lus — aucune supposition)
- [x] Baseline mesurée à froid : 441/441 Vitest · Playwright bloqué env (chromium réinstallé ✓) · TSC src 0
- [x] Écarts GO prompt ↔ réalité documentés (pages/endpoints inexistants, MassMessage sans UI, dueAt NOT NULL, bundle 250 KB)
- [x] Plan de restauration déterministe identifié (artefact scellé = source exacte)
- [ ] **Validation direction du prérequis 8H-0 + périmètres ajustés** ← en attente

**Recommandation : GO conditionnel** — GO dès validation de 8H-0 et des périmètres ajustés ; NO-GO sur le périmètre 8H-1 tel qu'écrit (il référence des routes qui n'existent pas ; l'exécuter produirait du code mort).
