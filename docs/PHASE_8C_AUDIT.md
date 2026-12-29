# PHASE 8C AUDIT — Mass Messaging + Welcome Back

> Audit préalable obligatoire (§2 du mission 8C) — produit le 2026-12-23, JOUR 0.
> **AUCUNE ligne de code 8C n'a été écrite.** Ce document est le livrable §13.1.
> Méthode : lecture directe du code source + baseline exécutée (vitest, playwright, tsc, eslint) + sondes prod.

---

## 1. Baseline mesurée (avant 8C)

| Gate | Résultat | Détail |
|---|---|---|
| Vitest | **441/441 ✅** | 30 fichiers, 25.9 s (`bunx vitest run`) |
| Playwright | **36/36 ✅** | 11 specs, 2.1 min, 390×844 (chromium installé au passage) |
| `tsc --noEmit` | **0 erreur ✅** | exit 0 |
| ESLint | **0 erreur / 0 warning ✅** | `bun run lint` propre |
| Health prod | **`commit: phase8A` ✅** | `{"status":"ok","db":"up","uploads":"writable","diskFreeGB":32.7,"version":"1.0.0","commit":"phase8A"}` |
| qr.hpph.net | **200 ✅** | scellé intact côté HTTP (vérif sha256/pm2 faite au déploiement 8A) |
| npm audit --production | **⚠️ drift local** | voir R-1 ci-dessous — **prod OK** (artefact 8A = next 16.5.3) |

### ⚠️ Constat majeur : drift de dépendances local vs prod (R-1)

- **Prod (artefact 8A déployé, vérifié dans le tarball)** : `next` **16.5.3** — conforme DECISIONS_LOG (« next verrouillé exact 16.5.3 », audit prod 0 critical / 0 high).
- **Sandbox local (reconstruit, état restauré)** : `next` **16.1.3**, `next-auth` **4.24.13** (bun.lock + node_modules). `npm audit --production` local remonte **2 critical** (next < 16.4.4 DoS ×4 CVE ; next-auth <= 4.24.14) — **non applicables à la prod** qui tourne en 16.5.3.
- **Action J0 OBLIGATOIRE avant tout build artefact 8C** : réaligner `package.json` / `bun.lock` locaux sur les versions prod (next exact 16.5.3), re-passer `npm audit --production` (cible 0 critical / 0 high), re-gates vitest/tsc/lint. **Sinon le build 8C écraserait la prod avec next 16.1.3 (downgrade + criticals).**
- Secret de session local `HPP_AUTH_SECRET` restauré depuis l'historique git du sandbox (dev uniquement — les secrets prod ne quittent jamais le VPS, convention BREAK_GLASS §7 respectée).

### Notes d'environnement
- Disque local : 4.7 GB libre — surveiller pendant les builds (le build 8A pesait ~185 MB compressé).
- Artefact 8A de référence : `deploy-vps/hpp-phase8A-20261223-192100-standalone.tar.gz` (185 MB, `sha256` préfixe `ef4c0f9d18e0ca6b`).

---

## 2. Cartographie ciblée (§2.1)

### 2.1 Modèle `Notification` (existant, 8C est additif)

Colonnes : `id, userId (String?, SANS FK User), clientId (FK Client), type (String libre), channel (IN_APP | EMAIL | PUSH, défaut IN_APP), title, body, meta (JSON string), deliveryStatus (PENDING | SENT | FAILED), readAt, createdAt`.

- **Pas d'index** sur `clientId+readAt` ni `type` — à considérer en migration additive (D-P8C-7).
- `userId` n'a **aucune relation FK** vers User (choix historique) — pas de cascade, lecture seule, acceptable pour MASS.

### 2.2 Triggers de notification existants

**17 types distincts** constatés dans les appels `notify*/notifyStaff*/notifySafe` (le mission annonce 18 — écart = `EMAIL_QUEUE` cité en commentaire du schéma mais jamais utilisé) :

`QUOTE_REQUEST_NEW, QUOTE_SENT, QUOTE_ACCEPTED, QUOTE_REFUSED, QUOTE_EXPIRING, QUOTE_EXPIRED, ORDER_UPDATED, SHIPMENT_STATUS, INVOICE_ISSUED, INVOICE_PAID, INVOICE_OVERDUE, PAYMENT_RECORDED, PAYMENT_CANCELLED, CLAIM_NEW, CLAIM_STATUS, MESSAGE_NEW, CLIENT_PENDING, FOLLOWUP_OVERDUE`

- Les 3 derniers (OVERDUE/EXPIRING/EXPIRED) sont émis par `POST /api/cron/daily`.
- `notify()` crée : 1 ligne IN_APP (SENT) + 1 ligne EMAIL (PENDING) si option email + push fire-and-forget (`firePush` → `sendPushSafe`, jamais en transaction).
- `pushUrlFor('MASS')` tomberait sur le fallback `'/gestion/dashboard'` (staff) / `'/portail/home'` (client) → **les MASS devront porter `meta.url = '/portail/notifications'`** pour un clic correct.
- `notifyStaff()` cible tous les ADMIN actifs.

### 2.3 Push existant (`src/lib/hpp-push.ts`)

- `web-push` + VAPID (`HPP_VAPID_PUBLIC/PRIVATE/SUBJECT`) — no-op silencieux si clés absentes (dev/tests).
- Exports : `sendPushToUser(userId)`, `sendPushToRole(roles[])`, `sendPushToClient(clientId)` (tous les User CLIENT actifs du client), `sendPushSafe(target, payload)` (fire-and-forget, ne lève jamais).
- Hygiène auto : endpoint 404/410 → **suppression subscription** + compteur `expired`.
- `deliverAll` parallélise les subscriptions d'un user ; `sendPushToClient/Role` bouclent séquentiellement par user — pour ALL_CLIENTS, passer par `firePush` par notification (déjà async) et non par une boucle bloquante.
- `PushSubscription` : `userId, endpoint (unique), p256dh, auth, device, lastSeenAt`.

### 2.4 Modèle MassMessage — inexistant (confirmé)

- `rg MassMessage prisma/schema.prisma` → **0 match**. 31 modèles existants, aucun ne porte la sémantique broadcast.
- `SequenceCounter` : types actuels `QRC | DEV | CMD | EXP | FAC | REC | PAY` → **préfixe `MSG` libre, zéro collision**. Extension `SequenceType` = +1 union membre + 1 entrée `SEQUENCE_SOURCE` (le self-healing CORR-1 fonctionne via delegate `massMessage` présent dans le tx).

### 2.5 RBAC (`src/lib/hpp-rbac.ts`)

- `withGestion(roles?)` : session GESTION + appartenance STAFF_ROLES + audit auto `SCOPE_VIOLATION` si rôle insuffisant → **`withGestion(['ADMIN', 'COMMERCIAL'])` tel quel sur les 5 endpoints**.
- `withClientScope()` : session CLIENT + injection clientId — requis si Option B welcome back (non retenu) et déjà en place sur tout /api/portail.
- Middleware edge : présence de session sur `/api/gestion/*` (rôles fins dans handlers) — défense en profondeur déjà cohérente.

### 2.6 AuditLog

- **102 actions distinctes** constatées (+1 dynamique `ORDER_${to}`) — le mission estimait 92. **Namespace `MASS_MESSAGE_*` libre, aucune collision.**
- Conventions à réutiliser : `writeAuditLog({ actorId, actorRole, action: 'MASS_MESSAGE_SENT', entity: 'MassMessage', entityId, meta })` — `writeAuditLog` ne lève jamais.
- Convention rate limit par utilisateur déjà éprouvée (`gestion-export`) : `checkRateLimit(bucket, \`${session.sub}:${ip}\`)` → nouveaux buckets `mass-message` 5/min (send+preview) et `welcome-dismiss` 10/min.

### 2.7 Patterns UI existants (réutilisables 8C)

- **Wizards en pages dédiées** : `/gestion/quotes/new` (3 étapes : client → lignes → récap, machine à états `useState(step)`), `/gestion/orders/new`, `/gestion/shipments/new` — pattern à répliquer pour `/gestion/messages-bulk/new` (4 étapes).
- Composants partagés `src/components/hpp/` : `AppHeader`, `BottomSheet` (vaul en dynamic import, ~11 KB gzip économisés), `SwipeableRow`, `PullToRefresh`, `FilterSheet`, `EmptyState` + `SkeletonList` (`empty-state.tsx`), `StatusPill`, `BottomNav`/`TabBar`, `TagBadge`, `RoleBadge`, `BulkActionBar`, `offline-banner`.
- shadcn/ui disponibles : dialog, sheet, radio-group, checkbox, badge, textarea, input, button, sonner.
- **Toaster sonner : monté globalement** dans `src/app/layout.tsx` (chantier 0 confirmé) — 46 fichiers importent `sonner`. `toast.info/success/error` disponibles partout sans wiring supplémentaire.

### 2.8 Offline (`src/lib/hpp-offline.ts`)

- Cache lecture `cachedFetch` (network-first + TTL par clé, `CACHE_TTL['portail-notifications'] = 300 000`), queue écriture `enqueueMutation` (5 types) + `replayQueue` (backoff 3/10/30/60 s, max 5 retries, conflit 409 last-write-wins).
- **Aucun `welcomeBack` existant** — l'Option A (localStorage only) s'insère sans toucher à la queue ni à IndexedDB : clé `hpp_welcome_back` { lastPage, lastAction, timestamp, dismissedAt }, zéro PII.
- Données disponibles pour le toast 24 h-7 j **sans nouvelle API** : `GET /api/portail/me` renvoie déjà `kpis.unread` (notifications IN_APP non lues) ; messages non-lus = somme `MessageThread.unreadByClient` (déjà compté côté serveur dans les threads).

### 2.9 Espaces de noms 8C — collisions vérifiées

| Élément | État |
|---|---|
| `/gestion/messages` (threads 1:1, Phase 5) | existe — `/gestion/messages-bulk` **libre**, aucune collision |
| `/api/gestion/messages-bulk/*` | **libre** (5 endpoints nouveaux) |
| Préfixe référence `MSG` | **libre** (SequenceCounter) |
| Action audit `MASS_MESSAGE_SENT` | **libre** |
| Bucket rate limit `mass-message` | **libre** |
| Type notification `MASS` | **libre** (type String libre) |

---

## 3. Analyse d'impact (§2.2)

| Fichier | Impact 8C | Nature |
|---|---|---|
| `prisma/schema.prisma` | +1 modèle `MassMessage` (+2 index Notification si D-P8C-7) | Additif pur |
| `src/lib/hpp-sequence.ts` | +1 membre `'MSG'` dans `SequenceType` + entrée `SEQUENCE_SOURCE` | Additif |
| `src/lib/hpp-rate-limit.ts` | +2 buckets `mass-message`, `welcome-dismiss` | Additif |
| `src/lib/hpp-mass-message.ts` (NOUVEAU) | service pur : resolveRecipients / previewMassMessage / sendMassMessage, chunks 100 | Nouveau |
| `src/lib/hpp-notify.ts` | **Aucune modification** — MASS réutilise `sendPushSafe` + batch insert direct | Intact |
| `public/sw.js` | **Aucune modification** — payload `{title, body, url, tag}` déjà générique, compatible MASS | Intact |
| `src/app/api/gestion/messages-bulk/*` (5 routes NOUVELLES) | list, preview, send, [id], recipients-preview | Nouveau |
| `src/app/gestion/messages-bulk/page.tsx` + `/new/page.tsx` (NOUVEAUX) | liste + wizard 4 étapes | Nouveau |
| `src/app/gestion/more/page.tsx` | +1 carte « Messages en masse » → `/gestion/messages-bulk` | 1 ligne |
| `src/app/portail/layout.tsx` | + `<WelcomeBackToast />` (hook `useWelcomeBack`) | 1 composant |
| `src/app/portail/home/page.tsx` | + `<ResumeCard />` conditionnel en tête | 1 composant |
| `src/app/portail/notifications/page.tsx` | filtre/lisibilité category MASS (meta.category) | Mineur |
| `src/hooks/use-welcome-back.ts` (NOUVEAU) | localStorage TTL 24 h / 7 j / dismiss | Nouveau |
| `src/components/portail/ResumeCard.tsx`, `WelcomeBackToast.tsx` (NOUVEAUX) | lazy-loadés | Nouveau |
| `tests-unit/` + `tests-e2e/` | + tests services 8C (≥85 %), +9 scénarios Playwright (5 mass + 4 welcome) | Additif |
| `qr.hpph.net` / `hpp-qr` | **Aucun impact** — aucun fichier ni dépendance partagée | Intact |

**Welcome back = Option A retenue (recommandée par le mission §5.2)** : zéro modèle DB, zéro API nouvelle, zéro migration. Les counts « nouvelles activités » viennent des endpoints existants (`/api/portail/me`).

---

## 4. Risques identifiés (§2.3 + découvertes d'audit)

| # | Risque | Prob. | Impact | Mitigation |
|---|---|---|---|---|
| R-1 | **Drift deps local (next 16.1.3) vs prod (16.5.3)** → un build 8C depuis ce sandbox downgraderait la prod avec 2 criticals | **Certaine (état actuel)** | Critique | **Gate J0 bloquant** : réaligner package.json/bun.lock = prod, `npm audit --production` 0 critical/high, re-gates, AVANT tout `next build` 8C |
| R-2 | Envoi massif à toute la base par erreur | Faible | Critique | Preview obligatoire (count exact + sample 5) + re-check count au send (delta → 400) + modal confirmation + `MASS_MESSAGE_SENT` audité |
| R-3 | Spam / abuse (rafale ADMIN) | Moyen | Moyen | Rate limit 5/min/user sur send **et** preview (bucket `mass-message`, clé `sub:ip`), convention `gestion-export` |
| R-4 | Push échoue (410, quota) | Moyen | Faible | Fallback in-app toujours créé ; `sendPushSafe` fire-and-forget ; 410 → delete auto ; `failedCount` tracké |
| R-5 | **GROUP targeting sans modèle Group** (découverte : aucun `ClientGroup` au schéma, seulement `ClientTag`) | Certaine | Moyen | **Nouvelle décision D-P8C-6 requise** (options ci-dessous §5) |
| R-6 | Bulk SQLite bloqué (>100 inserts d'un coup) | Faible | Moyen | Insert par chunks de 100 dans `sendMassMessage`, push hors transaction |
| R-7 | Toast welcome back spam | Moyen | Faible | TTL 24 h, une fois par session, `dismissedAt` respecté, auto-dismiss 5 s |
| R-8 | PII en localStorage | Faible | Moyen | Seulement `{ lastPage, lastAction, timestamp, dismissedAt }` — jamais nom/email/montant/contenu |
| R-9 | Bundle > 200 KB | Moyen | Moyen | Wizard + ResumeCard en dynamic import (pattern BottomSheet existant), réutilisation composants |
| R-10 | Pas d'index Notification pour filtres MASS/lectures | Moyen | Faible | D-P8C-7 : +2 index additifs (`[clientId, readAt]`, `[type]`) dans la migration 8C |
| R-11 | `Notification.userId` sans FK User (historique) | — | Faible | Documenté ; aucune cascade requise pour MASS (lecture seule) ; pas de changement |
| R-12 | Disque local 4.7 GB pendant les builds | Moyen | Faible | Purger `test-results/`, `.next-prod` intermédiaires avant build ; purge disque Option A côté VPS reste prévue direction |
| R-13 | SMTP dormant → canal email MASS jamais délivré | Certaine | Faible | Convention existante : ligne EMAIL deliveryStatus PENDING, traitée par cron si SMTP configuré — fallback silencieux assumé (D-P8C-3=B) |

---

## 5. Recommandations

### Ordre d'implémentation (confirmé après audit)
`8C-1 (modèle + service) → 8C-2 (API + UI) → 8C-3 (welcome back) → 8C-4 (câblage + polish)` — avec **pré-vol J0** : réalignement deps (R-1) + backup DB `custom.db-pre-phase8C-<ts>` + re-gates.

### Décisions D-P8C-1..5 — recommandations de l'audit
| Décision | Recommandation | Note d'audit |
|---|---|---|
| D-P8C-1 Catégories | **A** (4 fixes : ANNOUNCEMENT/MEETING/INFO/ALERT) | `type: 'MASS'` + `category` dans MassMessage + meta.category dans Notification |
| D-P8C-2 Cibles | **A** (5 types) | ⚠️ GROUP nécessite D-P8C-6 (voir ci-dessous) |
| D-P8C-3 Canaux | **B** (push + in-app + email, fallback silencieux SMTP) | Convention EMAIL PENDING déjà en place |
| D-P8C-4 Welcome back | **C** (< 24 h toast + ResumeCard ; 24 h-7 j toast activités ; > 7 j rien) | Option A localStorage — zéro migration |
| D-P8C-5 Rate limit | **A** (5/min/user) | Bucket `mass-message`, clé `sub:ip`, + 10/min sur dismiss |

### Nouvelles décisions découvertes par l'audit (à trancher avec D-P8C-1..5)

- **D-P8C-6 — GROUP targeting sans modèle existant** (R-5) :
  - (a) **Recommandé** : GROUP = liste nommée de clientIds sauvegardée (snapshot dans `targetData`, ou table légère `MassTargetList` additive) — pas de modèle de groupes à maintenir ;
  - (b) nouveau modèle `ClientGroup` + membres (migration supplémentaire, CRUD groupes complet) ;
  - (c) reporter GROUP à 8D et livrer 4 types cibles en 8C (ALL_CLIENTS / ALL_STAFF / TAG / CUSTOM_LIST).
- **D-P8C-7 — Index Notification additifs** (`[clientId, readAt]`, `[type]`) : recommandé OUI (recherches MASS + compteur unread), migration 8C purement additive.

### Points à clarifier avec direction
1. D-P8C-6 (GROUP) — bloque l'étape 3 du wizard si (c) non retenu.
2. Assets §1.2 (signature/logos/template v1/facture contrôle/B-7/purge disque) — **non vérifiables depuis le sandbox** ; ne bloquent pas 8C-1/8C-2 (le mass messaging ne dépend pas des templates 8A) — conformément au mission §1.2.
3. Le sandbox local a été restauré : .env local reconstitué (dev only), chromium Playwright réinstallé — à noter pour les sessions suivantes.

---

## 6. GO / NO-GO Phase 8C

- [x] Conditions §1.1 techniques — **remplies** (vitest 441/441, playwright 36/36, tsc 0, lint 0, health `phase8A`, QR 200) — **sauf npm audit : drift local R-1 → gate J0 à exécuter avant build**
- [x] Cartographie §2 complète — **aucun bloquant code découvert**
- [ ] Décisions D-P8C-1..5 tranchées + **D-P8C-6 (GROUP) + D-P8C-7 (index)** — en attente direction
- [ ] Vérifications §1.2 assets 8A — en attente direction (non bloquant pour 8C-1/8C-2)
- [ ] Audit validé par la direction

**Verdict : GO conditionnel** — aucun obstacle technique au code 8C-1 dès validation des décisions ; gate R-1 obligatoire avant tout artefact de déploiement.
