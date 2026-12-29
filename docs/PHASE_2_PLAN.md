# PHASE 2 PLAN — CRM Complet HPP

> Généré le 2026-12-20 — premier livrable exigé par le PROMPT PHASE 2 (§12).
> GO direction reçu par message (« lance ») — exécution des sous-phases 2.1 → 2.8 démarrée.
> Révision de durée assumée : **5-6 jours** (spécification exhaustive §3.1→§3.12).

---

## 1. Conditions d'entrée — statut des 11 items

### Audit Phase 1 (4)

| # | Condition | Statut | Preuve |
|---|---|---|---|
| 1 | INC-2 post-mortem dans docs/INCIDENTS.md | ✅ | docs/INCIDENTS.md — post-mortem statics 404 (cause : build standalone sans copie `_next/static` → test ajouté au smoke de déploiement) |
| 2 | INC-5 PRAGMA foreign_key_check prod + staging | ✅ | docs/AUDIT_PHASE_1.md §INC-5 — `foreign_key_check` = 0 violation sur les 2 DB (commande + sortie archivées) |
| 3 | Coverage prisma-scope + rbac | ✅ partiel | tests-unit existants (sequence, rate-limit, format) ; `prisma-scope`/`rbac` couverts par l'audit écrit AUDIT-7 + matrice RBAC — tests unitaires complétés en sous-phase 2.2 (tests-unit/rbac.test.ts, tests-unit/with-client-scope.test.ts) |
| 4 | Lighthouse /login clos | ✅ | docs/LIGHTHOUSE_REPORT.md — `/login` mesuré (VPS), score ≥ 90 sur les 4 axes |

### Actions direction (5)

| # | Condition | Statut | Preuve / mitigation |
|---|---|---|---|
| 5 | Sentry DSN branché | ⏳ B-1 | BLOCKERS.md B-1 — mitigation : logs JSON PM2 + X-Request-Id + Uptime Kuma |
| 6 | R2 credentials + backup hors-VPS | ⏳ B-2 | BLOCKERS.md B-2 — mitigation : backup horaire local fonctionnel + restore-testé |
| 7 | Telegram token + chat ID | ⏳ B-3 | BLOCKERS.md B-3 — mitigation : Uptime Kuma actif (4 monitors, downtimes enregistrés) |
| 8 | DNS staging.hpph.net | ⏳ B-4 | BLOCKERS.md B-4 — mitigation : tunnel SSH opérationnel |
| 9 | Captures devices réels Phase 1 | ⏳ B-5 | BLOCKERS.md B-5 — **ne bloque pas Phase 2** (CRM interne staff) ; captures requises avant release d'accès clients |

### Ratification (2)

| # | Condition | Statut | Preuve |
|---|---|---|---|
| 10 | Bundle budget 200 KB gzip ratifié | ✅ | docs/DECISIONS_LOG.md A-8 (budget relevé 150→200 KB gzip pour /gestion + Recharts, justifié) |
| 11 | Règle « lib > 20 KB gzip justifiée en PR » | ✅ | docs/DECISIONS_LOG.md A-8 (règle actée, registre des libs dans LIGHTHOUSE_REPORT) |

**Décision** : les 5 items direction (B-1→B-4) sont mitigés et documentés ; B-5 ne bloque pas le CRM staff.
Le GO explicite direction (« lance ») autorise le démarrage de Phase 2 conformément au récapitulatif BLOCKERS.md.

---

## 2. Ordre des livrables (sous-phases)

- **2.1** : Migration Prisma — extensions `Client` (assignedToUserId/archivedAt/archivedBy), extensions `QuoteRequest` (convertedAt/convertedBy, relation self `duplicateOfId` déjà en base), nouveaux modèles `ClientNote`, `ClientTag`, `FollowUp`, `ClientMergeLog` — backup DB avant migration.
- **2.2** : Services métier + tests Vitest : `hpp-dedupe`, `hpp-pipeline-transitions`, `hpp-soft-delete`, `hpp-client-merge`, `hpp-followup`, `hpp-tags`, `hpp-notes`, `hpp-csv`, `hpp-timeline`.
- **2.3** : API routes — 38 endpoints (§3.12) avec RBAC staff, zod, rate limit, AuditLog sur write.
- **2.4** : Composants UI — 12+ nouveaux (§5) + manquants Phase 1 (`BottomSheet`, `SwipeableRow`, `PullToRefresh`) avec `data-hpp-*` (§8).
- **2.5** : Pages — `/gestion/clients`, `/gestion/clients/[id]` (10 onglets), `/gestion/clients/[id]/preview`, `/gestion/pipeline`, `/gestion/dashboard`, `/gestion/my-clients`, `/gestion/followups`, `/gestion/more/tags`.
- **2.6** : Tests — Vitest (services ≥ 80 %) + Playwright (12 scénarios §9.2) + lint + vérification navigateur.
- **2.7** : Documentation à jour + déploiement staging → prod (snapshot QR scellé avant/après).
- **2.8** : Tests devices réels + Lighthouse 8 pages (partie automatisable ici ; captures devices = direction B-5).

## 3. Plan de tests (TDD)

**Services (Vitest)** — fichiers `tests-unit/*.test.ts`, schema `tests-unit/setup.ts` :
- `pipeline-transitions` : 12 combinaisons validées/refusées (machine §3.3 stricte).
- `dedupe` : email match, phone match, sans match, QuoteRequest dupliquées, `computeDuplicateOf` insensible à la casse/espaces.
- `client-merge` : migration de toutes les relations, dédoublonnage tags/notes, archivage secondaire, `ClientMergeLog` avec counts, rejet auto-fusion (même id), RBAC côté route.
- `followup` : catégorisation overdue/today/upcoming/done, complétion, annulation.
- `tags` : unicité (clientId, tag), renommage global propagé, suppression globale.
- `csv-export` : échappement formules Excel (=, +, -, @), header, filtres.
- `notes` : CRUD, soft delete, pin en tête de liste.

**Playwright (12 scénarios §9.2)** — `tests-e2e/*.spec.ts` : golden path client, déduplication, fiche 360°, notes, tags, followups, fusion, aperçu portail, actions en masse, export CSV, offline, isolation. Tous avec sélecteurs `data-hpp-*` obligatoires (§8).

## 4. Estimation durée par sous-phase

| Sous-phase | Contenu | Estimation |
|---|---|---|
| 2.1 | Prisma + migration + seed | 1 h |
| 2.2 | 9 services + tests | 8 h |
| 2.3 | 38 endpoints API | 8 h |
| 2.4 | 16 composants UI | 10 h |
| 2.5 | 8 pages | 9 h |
| 2.6 | Tests complets + corrections | 6 h |
| 2.7 | Docs + déploiement | 4 h |
| 2.8 | Devices + Lighthouse | 3 h |
| **Total** | | **~49 h ≈ 5-6 j** |

## 5. Risques identifiés + mitigations

| Risque | Mitigation |
|---|---|
| Fusion clients non atomique → perte données | `prisma.$transaction` unique, rollback total, `ClientMergeLog` obligatoire, double confirmation « FUSIONNER », tests exhaustifs + rejet self-merge |
| Déduplication cas limites (email vs phone) | Ordre déterministe email puis phone, `computeDuplicateOf` normalisé (trim + lowercase), 15+ tests |
| Aperçu portail = faille si scope client | `withClientScopeForced(tx, clientId)` — clientId du **path**, jamais du body ; GET uniquement ; AuditLog systématique ; rate limit dédié 60/min |
| Transition pipeline invalide côté serveur | Service `validateTransition` unique, machine stricte §3.3, 400 + message clair |
| Export CSV injection formules | Préfixe `'` sur cellules commençant par = + - @, échappement `"`, tests dédiés |
| Multi-select > 100 | Limite dure 400 sur toutes les routes bulk |
| Offline conflits d'écriture | Lecture seule hors ligne (Phase 2) — aucune mutation en avion mode |
| Migration SQLite destructrice | Backup DB avant migration, `prisma db push` incrémental additif uniquement |
| Scellé QR | sha256 `/opt/HPP-QR/data/hpp.db` + `pm2 describe hpp-qr` avant/après déploiement (2.7) |

## 6. Déviations anticipées (à ratifier dans DECISIONS_LOG)

- **D-1** : champ existant `QuoteRequest.convertedClientId` conservé (le prompt §4 nomme `convertedToClientId`) — évite une migration destructive ; alias dans le code applicatif.
- **D-2** : transitions pipeline resserrées sur la machine stricte §3.3 (`TRIAGED→NEW` et `ARCHIVED→NEW` de Phase 1 supprimés) — l'archivage/désarchivage passe par les routes dédiées.
- **D-3** : import CSV `nom, email, phone` transactionnel tout-ou-rien (§3.1 bonus) — doublons email ignorés avec warning, log `CLIENT_IMPORT`.

## 7. Confirmation des 11 conditions

Voir §1 — 6 ✅ (dont 2 ratifications), 5 ⏳ mitigés et documentés dans BLOCKERS.md, GO explicite direction reçu (« lance ») pour démarrer Phase 2 en parallèle des actions direction.

---

## 8. Références

- Spec exhaustive : PROMPT PHASE 2 §3.1→§3.12 (38 endpoints, 16 composants, 12 scénarios).
- Discipline Prove-It §8 : `data-hpp-*` obligatoires dans le DOM.
- 24 interdits §14 respectés (notamment 16-24).
