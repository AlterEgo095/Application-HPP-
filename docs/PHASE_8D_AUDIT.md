# PHASE 8D AUDIT — Consentement granulaire + Tracking users + AI Assistant chat
**Date** : 2026-12-25 · **Base** : prod `phase8B` (8G-4 déploiement **PRÊT, en attente VPS_PASS** — cf. rapport 8G-4) · **Statut** : AUDIT — aucun code avant validation direction

---

## 1. Baseline (avant Phase 8D)

| Gate | Valeur réelle certifiée | Note |
|---|---|---|
| Vitest | **625/625** (562 baseline + 63 8G) | 0 failed — 8G validé |
| Playwright | **67/67** (58 + 9 8G) | 0 failed |
| TSC / Lint | 0 / 0 | re-vérifié ce jour (`tsc --noEmit` exit 0) |
| Health prod | `{"status":"ok","db":"up","diskFreeGB":29.1,"commit":"phase8B"}` | vérifié live ce jour |
| Artefact 8G scellé | `hpp-phase8G-20261225T095815Z-standalone.tar.gz` sha256 `330bab85…ac6` | **match attendu confirmé** sur le fichier local |
| QR scellé | `2023294953ac0b09…16a3f6f3` | contrôle SSH nécessite VPS_PASS (deploy script : sceau avant/après + gate) |
| Cron daily | `{"ok":true,…,"emailsPending":13,"emailRetry":{"dormant":true}}` | staging local 8G validé |
| INVARIANT INC-8B-0 | `db push` INTERDIT | migration SQL idempotente versionnée uniquement |
| Bundle | ≤ 250 KB gzip | contrainte renforcée 8D (AssistantChat lazy) |

**Pré-vol 8G-4 exécuté ce jour (sans VPS_PASS)** : health prod `phase8B` ✅ · artefact scellé sha256 match ✅ · disque 29.1 GB ✅ (gate ≥ 5 Go) · accès SSH **bloqué** (paramiko : « ERREUR : variable VPS_PASS manquante ») — déploiement 8G-4 **prêt à exécuter** dès réception du secret (§9).

---

## 2. Périmètre 8D

| Sous-phase | Contenu | Décision source |
|---|---|---|
| **8D-1** | Consentement granulaire : modèle `UserConsent`, UI `/portail/profile/consent`, wizard inscription, révocation → purge async | D-P8-2 = C (acté) |
| **8D-2** | Tracking users : `whatsappNumber`, `deviceModel`, `deviceOs`, `lastKnownLocation` (JSON), `lastKnownIp` — collecte conditionnelle au consentement, **JAMAIS continu** | D-P8-2 |
| **8D-3** | AI Assistant chat : `chatAssistant(message, context)` sur SDK 8E, page `/gestion/assistant`, suggestions contextuelles, **0 PII au LLM** | D-P8-1 = B modifié |

---

## 3. Cartographie existante (ce qui est déjà en place)

### 3.1 Modèle User (`prisma/schema.prisma:18`)
- Champs identité/auth : email unique, role, phone, clientId, tokenVersion, totpSecret, isActive…
- **Phase 7.5 déjà présent** : `lastLoginAt`, `lastLoginIp` (audit de connexion) — ces champs restent des champs d'**audit auth**, distincts des champs **tracking 8D** (consentement requis)
- **Absent** : `whatsappNumber`, `deviceModel`, `deviceOs`, `lastKnownLocation`, `lastKnownIp`, et **aucun modèle `UserConsent`** → tout 8D est additif

### 3.2 Flux de connexion — hook naturel de collecte (`src/app/api/auth/gestion/login/route.ts:98`)
```ts
await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), lastLoginIp: ip } })
```
- Point d'injection unique et déjà instrumenté pour 8D-2 (device info + lastKnownIp **si consentement DEVICE_INFO actif**)
- Côté client : page login → `navigator.geolocation` une seule fois (D-P8D-3=A) si consentement GEOLOCATION actif et `lastKnownLocation` vide — refus navigateur = fallback silencieux, **aucun blocage**

### 3.3 Assistant IA 8E (`src/lib/hpp-ai-assistant.ts`) — socle 8D-3
- `correctText` / `rephraseText` opérationnels ; SDK **in-house** `z-ai-web-dev-sdk` (aucune clé API, aucun SaaS externe) ; singleton + timeout 10 s ; **kill switch** `HPP_AI_ASSISTANT=off` ; fallback **rule-based transparent** (`fallbackUsed: true`) ; cap `AI_TEXT_MAX=4000`
- Sécurité 8E déjà éprouvée : payload LLM = texte brut uniquement, audit `AI_CORRECTION_REQUEST` **sans contenu** (`{textLength, fallbackUsed, iaAvailable}`) — le pattern 8D-3 l'étend : **contexte synthétique seulement** (counts, aggregates, moyennes)
- Extension 8D : `chatAssistant(message, context)` → même pipeline (singleton/timeout/fallback/kill switch), routes existantes `/api/gestion/ai/{correct,rephrase}` → ajout `/api/gestion/ai/chat`

### 3.4 Rate limiting (`src/lib/hpp-rate-limit.ts`)
- Bucket **`ai-assistant` : 10/min/user existe déjà** (8E-3) → réutilisé tel quel pour `/api/gestion/ai/chat` (D-P8D-5) — zéro nouveau bucket nécessaire
- Pattern clé `userId` éprouvé (mass-message, gestion-email, gestion-search…)

### 3.5 Audit (`src/lib/hpp-audit.ts` + `hpp-audit-viewer.ts`)
- `AuditLog{actorId, actorRole, action, entity, entityId, meta, ip}` — générique, meta JSON
- `CRITICAL_ACTIONS` (viewer) : 8D n'ajoute **aucune action critique** ; actions nouvelles `CONSENT_GRANTED`, `CONSENT_REVOKED`, `CONSENT_DATA_PURGED`, `AI_CHAT_REQUEST` (sans contenu) = traçabilité standard

### 3.6 Portail & inscription
- Profil : `src/app/portail/profile/page.tsx` + API `src/app/api/portail/profile/{route.ts, password, sessions, webauthn, logout-all}` — la page consentement `/portail/profile/consent` (D-P8D-7=A) s'insère dans l'arborescence existante ; API nouvelle `POST/GET /api/portail/profile/consent`
- Inscription : `src/app/api/auth/register/route.ts` (bucket `auth-register`) → wizard consentement post-inscription (pas de pré-cochage) — la route register reste inchangée, le wizard est une étape UI portail après 1re connexion
- WhatsApp (D-P8D-4=A) : champ manuel dans profil, **persisté seulement si consentement WHATSAPP actif**

### 3.7 Sources d'agrégats pour le contexte AI (0 PII)
- `/api/gestion/dashboard/route.ts` — counts/kanban
- `/api/gestion/reports/{revenue, top-clients, payment-methods, shipments}` — agrégats déjà calculés
- Context builder 8D-3 = **whitelist numérique** (counts, montants agrégés, moyennes, dates) — aucun nom/email/téléphone/adresse ne quitte le serveur

### 3.8 RBAC (`RBAC_MATRIX.md`, `withGestion(roles?)`)
- Convention établie : ADMIN tout · ADMIN+COMMERCIAL métier · OPERATIONS colis
- `/gestion/assistant` (D-P8D-6=A) : **ADMIN + COMMERCIAL** (suggestions « Clients à relancer » = périmètre commercial ; OPERATIONS exclu — aucun besoin chat, agrégats scoped par rôle)

---

## 4. Analyse d'impact par sous-phase

### 4.1 8D-1 — Consentement granulaire

**DB (migration `deploy-vps/phase8D-migration.sql` — 100% additive, idempotente, garde FTS)** :
- Table `UserConsent` : `id`, `userId` FK→User, `consentType` (TEXT ∈ DEVICE_INFO | GEOLOCATION | WHATSAPP | ANALYTICS), `granted` (BOOLEAN), `grantedAt` (DATETIME?), `revokedAt` (DATETIME?), `version` (TEXT, ex. `v1-2026-12`), `ipAddress` (TEXT?), `userAgent` (TEXT?), `createdAt/updatedAt`
- Unique `@@unique([userId, consentType])` (upsert idempotent — pattern D-P8G-4 réactions) + index `userId`, index `granted`
- **Aucun DROP/DELETE, aucun touch FTS, aucun trigger** (audit applicatif suffisant)
- Re-consentement si `version` change (comparaison serveur, badge UI « version mise à jour »)

**API** :
- `GET /api/portail/profile/consent` — état des 4 consentements (portail, self)
- `POST /api/portail/profile/consent` — zod `{consents: {DEVICE_INFO?: bool, GEOLOCATION?: bool, WHATSAPP?: bool, ANALYTICS?: bool}}`, upsert, audit `CONSENT_GRANTED`/`CONSENT_REVOKED` (sans valeur booléenne dans meta — juste type+version)
- Révocation : `granted=false, revokedAt=now` immédiat + **purge async fire-and-forget** (reset des champs User concernés) + audit `CONSENT_DATA_PURGED` ; **filet de résilience** : le cron daily purge les `revokedAt NOT NULL` non purgés (pattern INC-12 non-bloquant, réponse cron enrichie `consentsPurged`)

**UI** :
- `/portail/profile/consent` (D-P8D-7=A) : 4 toggles + texte clair par finalité + « Tout accepter / Tout refuser » + version affichée ; refus = **aucune perte de service** (fonctions de base intactes)
- Wizard inscription : étape consentement après 1re connexion, **aucune pré-cochée**, « Passer » visible
- Profil : section « Données collectées » (transparence RGPD — liste des données détenues + bouton révoquer par finalité)

### 4.2 8D-2 — Tracking users (dernière position seulement)

**DB** : 5 colonnes additives sur `"User"` : `whatsappNumber TEXT`, `deviceModel TEXT`, `deviceOs TEXT`, `lastKnownLocation TEXT` (JSON `{lat,lng,accuracy,at}`), `lastKnownIp TEXT` — toutes nullables, `ALTER TABLE ADD COLUMN` (sûr SQLite, idempotent via `PRAGMA table_info` guard)

**Collecte** :
| Donnée | Déclencheur (D-P8D-2/3/4 = A) | Condition |
|---|---|---|
| Device info | **Au login** (parse userAgent) | consentement DEVICE_INFO actif |
| lastKnownIp | Au login | consentement DEVICE_INFO actif |
| Géoloc | **1re fois au login** (navigateur, 1 seul prompt) | consentement GEOLOCATION actif + `lastKnownLocation` vide ; refus → fallback silencieux |
| WhatsApp | **Champ manuel profil** | consentement WHATSAPP actif |

- **Parseur UA in-house** (regex légères iOS/Android/Windows/macOS + navigateur) — **aucune nouvelle dépendance npm** (contrainte bundle)
- Endpoint réception : `POST /api/portail/profile/device-context` (portail auth), upsert conditionné consentement lu **côté serveur** (jamais confié au client)
- **JAMAIS de tracking continu** : aucun listener, aucun heartbeat, aucune boucle — écriture unique au login/action manuelle uniquement
- Purge révocation : reset `deviceModel/deviceOs/lastKnownLocation/lastKnownIp/whatsappNumber` → `NULL`

### 4.3 8D-3 — AI Assistant chat

**Lib** (`hpp-ai-assistant.ts` étendu) :
- `chatAssistant(message: string, context: AiChatContext): Promise<AiChatResult>` — system prompt « assistant HPP » + contexte synthétique sérialisé (counts/agg only) + historique limité (10 tours max, côté client)
- Fallback rule-based si SDK KO/timeout : réponses préparatoires par intention (regex mots-clés : impayés, relances, expéditions…) — **jamais d'échec 5xx visible**
- Kill switch `HPP_AI_ASSISTANT=off` → page affiche « Assistant indisponible » + suggestions restent rule-based

**API** : `POST /api/gestion/ai/chat` — `withGestion(['ADMIN','COMMERCIAL'])`, bucket `ai-assistant` (10/min/user), zod `{message: string ≤2000, history: ≤10}` ; contexte construit **serveur** selon rôle (COMMERCIAL = ses clients only) ; audit `AI_CHAT_REQUEST` `{messageLength, contextKeys, fallbackUsed, iaAvailable}` — **jamais le contenu**

**UI** : `/gestion/assistant` (D-P8D-6=A) — page dédiée : chat + 4 suggestions rapides (« Résumé du jour », « Clients à relancer », « Top 5 clients », « Factures impayées ») ; composant `AssistantChat` **lazy-loaded** (`dynamic import` — pattern TipTap 8G) ; badge « IA in-house — 0 PII transmise » ; RBAC menu gestion

---

## 5. Risques & mitigations

| # | Risque | Mitigation 8D |
|---|---|---|
| R1 | **RGPD / loi RDC** — collecte sans base légale | Consentement explicite granulaire révocable + version + horodatage + IP/UA d' preuve ; refus sans perte de service ; texte finalité par case |
| R2 | **PII au LLM** | Context builder whitelist numérique ; **test unitaire asserting** le prompt ne contient aucun champ string identifiant (name/email/phone/address) ; audit sans contenu |
| R3 | Géoloc refus navigateur | Fallback silencieux (catch → rien), aucun blocage, aucun re-prompt agressif (1 seul prompt si consentement actif + position vide) |
| R4 | Révocation incomplète | Purge async immédiate + filet cron daily (`consentsPurged`) + audit purge |
| R5 | Tracking continu dérivant | Aucun listener continu ; écriture uniquement au login ; revue code gate « 0 setInterval/heartbeat » |
| R6 | Bundle > 250 KB | `AssistantChat` lazy ; 0 nouvelle dépendance npm (UA parser in-house, géoloc = API navigateur) ; mesure gzip en gate build |
| R7 | Abus chat (coût/Spam) | Bucket `ai-assistant` 10/min/user (existant) + cap message 2000 chars + historique ≤10 |
| R8 | DB prod (INC-8B-0) | Migration SQL additive idempotente ×2 + garde FTS dans `phase8D-deploy.sh` (pattern 8G éprouvé) |
| R9 | QR scellé | Aucune modification app QR ; sceau avant/après en gate deploy |
| R10 | Consents orphelins (user supprimé) | FK ON DELETE cascade (pattern existant) + purge orphelines cron |

---

## 6. Non-régression

- Baseline **625 Vitest + 67 Playwright** MUST rester verts — aucune modification des modèles/composants existants hors ajouts additifs (User : colonnes only ; aucune colonne existante touchée)
- FTS5 (`source:'fts5'`) · PDF immuable · cron daily enrichi (`consentsPurged` additif) · QR scellé · matrice RBAC §7 stricte (`/gestion/assistant` = ADMIN+COMMERCIAL)
- sw.js : **0 modification** (aucun endpoint 8D ne nécessite cache offline)
- Portail client existant : aucune régression (page consentement nouvelle route, profil = section ajoutée)

## 7. Tests prévus (estimation)

| Type | Contenu | Volume |
|---|---|---|
| Unit — consent | Validation zod, upsert unique, révocation + purge champs, re-consent version, RBAC self-only | ~14 |
| Unit — tracking | Parseur UA (5 OS × navigateurs), conditionnement consentement serveur, géoloc payload JSON | ~10 |
| Unit — AI chat | Context builder whitelist (assert 0 PII string), fallback rule-based, kill switch, rate limit 10/min, audit sans contenu | ~14 |
| E2E | Wizard consentement (refus OK), toggles + révocation profil, section « Données collectées », chat assistant (suggestion → réponse, 429 après 11e) | ~9 |
| **Total** | | **~+47 unit · +9 e2e** |

## 8. Livrables 8D (après validation)

1. `deploy-vps/phase8D-migration.sql` + `scripts/apply-phase8D-migration.ts` (pattern 8G)
2. Schema prisma (`UserConsent` + 5 colonnes User) — `prisma generate` seul, **jamais `db push`**
3. Libs : `hpp-consent.ts` (finalités/version/purge), `hpp-device.ts` (parseur UA), `hpp-ai-context.ts` (contexte synthétique), `hpp-ai-assistant.ts` étendu (`chatAssistant`)
4. API : `/api/portail/profile/consent`, `/api/portail/profile/device-context`, `/api/gestion/ai/chat`
5. UI : `/portail/profile/consent`, wizard inscription, section profil « Données collectées », `/gestion/assistant`
6. Rate limit : bucket `ai-assistant` réutilisé (déjà 10/min/user)
7. Deploy : `phase8D-build.sh` + `phase8D-deploy.sh` (pattern 8G : backup T0 → migration idempotente ×2 → garde FTS → swap → `HPP_COMMIT=phase8D` + pm2 save → smoke 12 points → sceau QR)
8. Tests : ~+47 unit + ~+9 e2e (baseline 625/67 → ~672/76)

## 9. État 8G-4 (prérequis opérationnel)

- Script `phase8G-deploy.sh` **prêt** ; artefact scellé sha256 vérifié (`330bab85…ac6` = tarball local `hpp-phase8G-20261225T095815Z-standalone.tar.gz`) ; health prod pré-vol `phase8B` OK
- **Bloqué uniquement sur VPS_PASS** (paramiko : secret absent). Commande unique prête :
  ```bash
  python3 deploy-vps/sftp_put.py dist/hpp-phase8G-20261225T095815Z-standalone.tar.gz /opt/HPP-APP/deploy-vps/ && \
  python3 deploy-vps/sftp_put.py deploy-vps/phase8G-migration.sql /opt/HPP-APP/deploy-vps/ && \
  VPS_PASS='…' python3 deploy-vps/ssh_run.py "8G-4" <<'EOS'
  EXPECTED_SHA='330bab85f333a2d5f3b15abaaae4340307f785fcccbb1f85f97f52d232636ac6' \
  CRON_SECRET='<secret prod>' bash /opt/HPP-APP/deploy-vps/phase8G-deploy.sh
  EOS
  ```
- Toute gate échouée → STOP + rollback (procédure intégrée au script) + rapport incident
