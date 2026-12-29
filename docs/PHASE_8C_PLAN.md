# PHASE 8C PLAN — Mass Messaging + Welcome Back

Date : 2026-12-23 · Statut : prêt pour validation direction · Décisions D-P8C-1..7 verrouillées par le GO 8C

## 1. Prérequis

- **R-1 fermé ✅** — preuves chiffrées :
  - `next` **16.1.3 → 16.5.3 exact** (aligné prod, caret supprimé) · `eslint-config-next` volontairement figé à 16.1.3 + `eslint-plugin-react-hooks` 7.0.1 (règles v7.1 `set-state-in-effect` différées — dette toolchain documentée)
  - `next-auth` **retiré** (0 import prouvé dans src/tests/scripts/prisma)
  - `npm audit --production` : **0 critical / 0 high / 0 moderate** (1 low `diff` transitoire) — via overrides `defu/deepmerge-ts/effect/js-cookie/lodash/lodash-es/picomatch/prismjs/source-map-js` + `prisma` CLI déplacé en devDependencies (build-time only, runtime = `@prisma/client` uniquement)
  - Baseline : **TSC 0 ✅ · Lint 0 ✅ · Vitest 441/441 ✅ · Playwright 36/36 ✅**
- **Décisions appliquées** : D-P8C-1 (4 catégories fixes), D-P8C-2 (5 targetTypes), D-P8C-3 (push+inapp+email, SMTP dormant → fallback silencieux), D-P8C-4 (welcome back <24h / 24h-7j / >7j), D-P8C-5 (rate limit 5/min/user), D-P8C-6 (SavedRecipientList liste nommée), D-P8C-7 (2 index Notification additifs + colonne `category` — n'existe pas encore dans le modèle actuel)
- **Assets §1.2** : à confirmer par la direction (signature, logos, template v1, B-7) — **non bloquants** pour 8C-1/8C-2 ; statut tracé dans docs/BLOCKERS.md
- ⚠️ Incident environnement traité avant code : `db/custom.db` corrompue (SQLITE_CORRUPT Tree 40) → récupération 2878 lignes / 0 perte (`scripts/db-recover-phase8c.mjs`, integrity ok, 0 orphelin FK) + `HPP_AUTH_SECRET` restaurée dans `.env` (incident déjà vu Phase 7.5)

## 2. Ordre d'implémentation

| Sous-phase | Contenu | Durée |
|---|---|---|
| 8C-1 | Modèles Prisma additifs (`MassMessage`, `SavedRecipientList`, `Notification.category` + 2 index) + service `hpp-mass-message.ts` + tests Vitest ≥85% | 8h |
| 8C-2 | 5 endpoints `/api/gestion/messages-bulk/*` + CRUD `/api/gestion/recipient-lists` + wizard 4 étapes + pages + Playwright (5 scénarios) | 8h |
| 8C-3 | Welcome back localStorage (hook + ResumeCard + toast + logout tracker) + Playwright (4 scénarios) | 6h |
| 8C-4 | Câblage final, lazy-load, Lighthouse ≥90, bundle ≤200KB gzip, notes | 4h |
| Déploiement | Backup DB → migration SQL additive → tarball → smoke → QR scellé vérifié avant/après | 1j |

## 3. Fichiers impactés (exhaustif — zéro collision vérifiée)

**Édition (existants) :**
- `prisma/schema.prisma` — 2 modèles + `Notification.category String @default("SYSTEM")` + `@@index([category, createdAt])` + `@@index([userId, category, readAt])`
- `src/lib/hpp-sequence.ts` — type `MSG` → `{ model: 'massMessage', field: 'reference', prefix: 'MSG' }`
- `src/lib/hpp-rate-limit.ts` — bucket `'mass-message': 5/60`
- `src/app/gestion/more/page.tsx` — cartes `more-link-messages-bulk` + `more-link-recipient-lists` (gate rôle)
- `src/app/portail/layout.tsx` + `src/app/gestion/layout.tsx` — montage WelcomeBack (lazy)
- `docs/RBAC_MATRIX.md`, `docs/DECISIONS_LOG.md`

**Nouveaux (aucun chemin existant) :**
- Service : `src/lib/hpp-mass-message.ts` · `src/lib/hpp-welcome-back.ts`
- API : `api/gestion/messages-bulk/route.ts` + `{preview,send}/route.ts` + `[id]/route.ts` + `recipients-preview/route.ts` · `api/gestion/recipient-lists/route.ts` + `[id]/route.ts`
- Pages : `gestion/messages-bulk/page.tsx` · `gestion/messages-bulk/new/page.tsx` · `gestion/more/recipient-lists/page.tsx`
- Composants : `components/hpp/mass-message/{mass-message-wizard,mass-message-row,category-picker,content-editor,target-selector,recipient-preview,send-confirmation-dialog,recipient-list-editor}.tsx` · `components/hpp/welcome-back/{resume-card,welcome-back-toast}.tsx`
- Hooks : `hooks/use-welcome-back.ts` · `hooks/use-logout-tracker.ts`
- Tests : `tests-unit/hpp-mass-message.test.ts` · `tests-e2e/12-mass-message.spec.ts` · `tests-e2e/13-welcome-back.spec.ts`
- Docs : `docs/PHASE_8C_NOTES.md`

## 4. Risques + mitigations

1. **Volume Notification** (ALL_CLIENTS = 1000+ lignes) → batch insert chunks de 100 dans la tx, push web fire-and-forget **hors tx**, email defer `EMAIL_QUEUE` (SMTP dormant = deliveryStatus PENDING, aucun crash)
2. **Drift preview→send** (nouveau client entre-temps) → re-check serveur du count au send ; écart → **400** avec count frais, jamais d'envoi partiel silencieux
3. **localStorage indisponible** (Safari privé / quotas) → wrapper try/catch silencieux, feature dégradée sans erreur visible
4. **Toast spam** → TTL 24h strict, `dismissedAt` respecté, 1 affichage max par session, 0 PII stocké
5. **FK/ordre insertion en rollback DB** → procédure de récupération déjà rodée (`scripts/db-recover-phase8c.mjs`) ; backup pré-migration obligatoire

## 5. Rollback par sous-phase

- **Avant 8C-1** : `cp db/custom.db db/custom.db-pre-phase8C-$(date -u +%Y%m%dT%H%M%SZ)` (sandbox) ; prod : backup VPS custom.db-pre-phase8C-<ts> avant migration
- **Migration** : SQL additive uniquement (`deploy-vps/phase8C-migration.sql`) — reverse = `DROP TABLE MassMessage/SavedRecipientList` + `DROP INDEX` + `ALTER TABLE Notification DROP COLUMN category` (0 perte de données métier)
- **Code** : tarball 8A conservé (`deploy-vps/hpp-phase8A-20261223-192100-standalone.tar.gz`) → swap sibling + `pm2 restart hpp-app` = retour arrière complet testé
- **QR scellé** : sha256 DB vérifié **avant ET après** chaque opération (`20232949…16a3f6f3`, pm2 hpp-qr 0 restart)

## 6. Estimation total

~26h dev (8+8+6+4) + 1 jour déploiement/staging/prod + smoke + tests devices réels (iPhone + Android wizard).

---

*Validation direction attendue avant code 8C-1 (§10 GO 8C). Les décisions D-P8C-1..7 étant déjà verrouillées dans le prompt GO, l'exécution peut démarrer dès validation du présent plan.*
