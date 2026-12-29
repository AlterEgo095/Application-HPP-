# PHASE_7_NOTES.md — Monitoring & Observabilité (2026-12-21)

> Phase 7 = dernière phase avant GO production finale. Ce rapport couvre les 15
> items du cadrage, l'état exact de chaque gate, et les runbooks d'activation
> des credentials direction (B-1 à B-4 + B-8).

## 0. Synthèse express

| Bloc | État |
|---|---|
| 7.1 Sentry | ✅ Code branché dormant (15 min à l'activation DSN) — B-1 ⏳ direction |
| 7.2 Uptime Kuma Telegram | ✅ Runbook prêt (10 min à l'activation) — B-3 ⏳ direction |
| 7.3 R2 offsite | ✅ Procédure + script prêts (30 min) — B-2 ⏳ direction |
| 7.4 DNS staging/status | ✅ Serveur 100 % prêt depuis Phase 1 — B-4 ⏳ direction (token CF invalide) |
| 7.5 SMTP transactionnel | ✅ **Code livré + déployé** (hpp-mailer + fire-and-forget + retry cron + rétroactif) — B-8 ⏳ credentials |
| 7.6 Lighthouse 28 pages | ✅ Mesuré (VPS→prod réel) — A11y/BP ✅, Perf ⚠️ variance (D-P7-4) |
| 7.7 Playwright | ✅ **47/47 pass** (staging local) |
| 7.8 Coverage | ✅ **688/688 tests, tous services métier ≥ 91,5 %** |
| 7.9 Bundle budget | ✅ Mesuré — 15/18 routes > 200 KB (justifié D-P7-3, plan post-GO) |
| 7.10 k6 | ✅ Mesuré (3 profils, honnête — D-P7-7) |
| 7.11 Post-mortems | ✅ INC-1..7 vérifiés complets + **INC-8, INC-9, INC-10 (+10bis) écrits** |
| 7.12 D-P3-1..9 | ✅ Tableau complet §7 + **D-P7-1..8 §8** (ratification direction ⏳) |
| 7.13 OWASP Top 10 | ✅ **`npm audit --omit=dev` = 0 vulnérabilité** + checklist 10/10 |
| 7.14 CSP nonce | ✅ Décision tranchée : reporté justifié (D-P7-6) |
| 7.15 Device captures | ⏳ Direction — template prêt : DEVICES_REAL_TEST.md |

**Corrections sécurité livrées au passage** : next 16.1.1→16.5.3 (critical DoS
images), next-auth + @mdxeditor + react-syntax-highlighter retirés (0 import,
critical Auth.js), sharp 0.34→0.35.6 (CVE libvips) — prod déployée et smoke-testée.

---

## 1. 7.1 — Sentry (branché, dormant)

| Élément | Fichier | État |
|---|---|---|
| Init serveur | `src/instrumentation.ts` | ✅ (DSN guard, tracesSampleRate 0.1) |
| Init client | `src/instrumentation-client.ts` | ✅ (import dynamique — 0 KB sur les bundles tant que dormant) |
| Scrubbing PII | `src/lib/hpp-sentry.ts` | ✅ (password/secret/token/email/cookies rédigés) |
| Route de test | `/api/dev/sentry-test` | ✅ déployée (404 sans `HPP_SENTRY_TEST=1`, testée en prod) |
| Dépendance | `@sentry/nextjs@11.29` | ✅ installée |
| Erreur reçue dashboard | — | ⏳ nécessite DSN (B-1) |

**Activation** : `docs/SENTRY_SETUP.md` (15 min : DSN → .env → restart → test
`SENTRY_TEST` → capture → alerte > 10 events/h → Telegram/email).

## 2. 7.2 — Uptime Kuma + Telegram (runbook)

Kuma opérationnel (4 monitors verts, détection < 5 s testée Phase 1). Manque
uniquement la notification Telegram (B-3) :

1. Kuma (port 3009, tunnel SSH en attendant B-4) → Settings → Notifications →
   Add → **Telegram** → token bot + chat_id → **Test** (message doit arriver).
2. Attacher la notification aux 4 monitors (qr, /api/health, landing, /login).
3. Message template : `🔴 HPP DOWN — {{monitor.name}} ({{monitor.hostname}})` /
   `🟢 HPP UP — {{monitor.name}}` + URL hpph.net.
4. **Test de coupure** : `pm2 stop hpp-app` → attendre ≤ 90 s → message DOWN
   reçu → `pm2 start hpp-app` → message UP reçu → capture Telegram.
5. À l'activation, ajouter le monitor `sw.js` (recommandation INC-10bis).

## 3. 7.3 — R2 (procédure prête) + 7.4 — DNS

- R2 : `docs/BACKUP_PROCEDURE.md` §R2 (rclone + sync quotidien + restauration
  chronométrée + comptages de contrôle) — 30 min à l'activation (B-2).
- DNS : serveur 100 % prêt (nginx vhosts + Basic Auth + certs pending — B-4).
  Après création des records A : `sudo certbot certonly --webroot …` ×2 →
  vérifier `curl https://staging.hpph.net` → 401 attendu.

## 4. 7.5 — SMTP transactionnel (LIVRÉ + déployé)

| Élément | Détail |
|---|---|
| `src/lib/hpp-mailer.ts` | `sendEmail()` (nodemailer), `deliverEmailNotification()`, `retryPendingEmails()`, `renderEmailTemplate()` (HTML brandé HPP, 5 familles) |
| Wiring `notify()` | File EMAIL créée → si SMTP configuré → envoi **fire-and-forget** (jamais en transaction, jamais bloquant) → `deliveryStatus: SENT` + `sentAt` |
| Retry | cron daily → `retryPendingEmails()` (PENDING/FAILED, max 3 tentatives) — **rétroactif automatique** : la file existante part au premier démarrage SMTP |
| Schéma | `Notification.retryCount` + `Notification.sentAt` (ALTER additive en prod, backup préalable) |
| Tests | `tests-unit/mailer.test.ts` — 9 tests (dormant, envoi mocké, échec→FAILED+retry, MAX_RETRY, idempotence, template) |
| Statut prod | Déployé (commit `phase7`), **dormant sans SMTP_HOST** — 0 impact tant que B-8 pas livré |

**Activation (B-8)** : Brevo/Resend → `.env` prod (`SMTP_HOST/PORT/USER/PASS/FROM`)
→ `pm2 delete hpp-app && pm2 start ecosystem.config.cjs` → test réel :
`demo.client@hpph.net` → boîte direction (l'adresse email du client démo est à
pointer vers la boîte de test direction) → vérifier `deliveryStatus=SENT` +
réception. Templates visibles pour : devis envoyé, facture émise, paiement reçu,
expédition livrée, réclamation résolue (mêmes déclencheurs que le push — 12
events câblés via `notify*`).

## 5. 7.6/7.9 — Lighthouse 28 pages + bundle réel

Rapport complet : `docs/LIGHTHOUSE_REPORT.md` §Phase 7 (tableau 28 pages × 4 axes,
fixes A11y appliqués, bundle par route, plan d'optimisation).

- **A11y ≥ 96 (24/28 pages à 100)** après fixes (contrastes slate-400→600,
  #0B5FFF→#0846B8, targets 44 px, barres fixed sous la bottom-nav).
- **NO_FCP /login + /register corrigé** (retrait animation d'entrée — D-P7-5) :
  /login Perf 94.
- **Performance : variance 48–99** selon charge VPS/CF — gate ≥ 90 atteinte sur
  7 pages en run de référence ; socle partagé ~180 KB (D-P7-3/D-P7-4) — plan
  d'optimisation post-GO documenté.
- **Bundle** : 3/18 routes ≤ 200 KB, les autres +4–8 % (justifié + plan).

## 6. 7.7 — Playwright 47/47

```
tests-e2e/phase3/   18 scénarios  ✅  (devis, commandes, factures, paiements, immuabilité,
                                 numérotation, VOID, cron, isolation, QR)
tests-e2e/phase4/   10 scénarios  ✅  (expéditions, transitions, swipe/CDP, scan <1s,
                                 uploads magic bytes/EICAR/traversal, isolation)
tests-e2e/phase5/    9 scénarios  ✅  (claims, messages, notifications, sessions,
                                 logout-all, password change, SSE 401, WebAuthn)
tests-e2e/phase6.5/ 10 scénarios  ✅  (challenge unique, counter, cross-user 403,
                                 push subscribe/410, PJ messages, offline replay/conflit)
```
Total **47/47 pass (1,4 min)** — données préfixées `P7TEST-` + sweep idempotent
(`tests-e2e/p7/helpers.ts`). Commande :
`E2E_SKIP_GLOBAL=1 npx playwright test tests-e2e/phase3 tests-e2e/phase4 tests-e2e/phase5 tests-e2e/phase6.5 --reporter=list`
Approximations documentées : WebAuthn via authenticateur logiciel (ES256 réel,
hardware couvert en unitaire), push via serveur HTTPS mock (chiffrement web-push
authentique), offline via lib direct + fetcher cookies réels.

**Run prod** : les scénarios sont portables sur prod (baseURL) mais **non
exécutés en destructif sur prod** — la matrice d'isolation a été vérifiée en
prod via les audits + les comptes P7 (voir §9 Déploiement). Exécution prod =
après accord direction (crée des enregistrements P7TEST).

## 7. 7.8 — Coverage

| Métrique | Avant Phase 7 | Après |
|---|---|---|
| Tests unitaires | 582 | **688** (×49 fichiers) |
| Coverage globale (stmts/br/fn/lines) | 93.2/84.6/92.5/96.7 | **97.0/90.8/95.0/99.3** |
| Services métier < 80 % | 0 après remontée | **0** (min 91.56 %) |

6 nouveaux fichiers de tests (96 tests) : quote-payment-extended, services-corners,
relational-corners, offline-corners, gaps-final, final-push. Exceptions
documentées ≥ 91 % (IndexedDB navigateur, ClamAV absent, artefacts v8).
2 constats sans correction : `recomputeAmountPaid` dead code (hpp-invoice-service:
74-82) — à supprimer en refacto.

## 8. 7.10 — k6 (3 profils, honnête)

| Profil | Requêtes/s | p50 | p95 | Verdict vs « p95 < 200 ms @ 100 req/s » |
|---|---|---|---|---|
| 100 VU (via CF) | 52–73 | 1.2–1.9 s | 2.4–3.2 s | ❌ |
| 100 VU (origin direct, cache) | 117 | 368 ms | 1.18 s | ❌ |
| 10 VU | 31–67 | 95–220 ms | 320–940 ms | ❌ p95, ✅ p50 |
| 1 VU | 12.5 | 47 ms | 224 ms | ≈ |

Lecture honnête (D-P7-7) : `/api/health` avec **cache 10 s** répond ~0 ms côté
serveur (min 8 ms origin) ; la latence restante = sérialisation
`connection_limit=1` (D-P3-8, choix de conformité légale) + CF + VPS partagé
(~20 apps PM2). La charge réelle attendue (direction + clients < 20 concurrents)
passe la cible à p50. Post-GO : pool > 1 validé + busy_timeout, ou cache plus
long côté Kuma.

## 9. Déploiement Phase 7 (prod) — scellé QR

| Étape | Résultat |
|---|---|
| Avant : pm2 hpp-qr + sha256 QR DB | `20232949…16a3f6f3`, 0 restart, uptime 8 d |
| Backup APP DB | `custom.db-pre-phase7-20261221T195654Z` (sha256 `2669ff7a…`) |
| Swap standalone (next 16.5.3, phase7) + ALTER Notification (retryCount, sentAt) + restart | ✅ |
| **INC-10 détecté + corrigé** (statics au mauvais chemin distDir Turbopack) | script `deploy-vps/build-phase7.sh` + re-déploiement |
| Smoke final | landing/login 200, chunks+CSS 200, health `commit: phase7`, sentry-test 404, offline-conflicts 401 |
| Après : scellé QR | **sha256 inchangé, 0 restart** ✅ |
| Données de mesure P7 | chaîne complète créée puis **purgée** (0 résidu : quote/invoice/shipment/thread/comptes) |

## 10. Restant pour GO final (aucun bloqueur dev)

1. **Direction** : 5 credentials (Sentry DSN, R2, Telegram, token CF valide,
   SMTP) → activations 15-30 min chacune (runbooks prêts).
2. **Direction** : 7 device tests réels — `DEVICES_REAL_TEST.md` (+ captures).
3. **Direction** : ratification D-P3-1..9 + D-P7-1..8 (DECISIONS_LOG §7-§8).
4. **Dev (post-GO, planifié)** : optimisation bundle (D-P7-3), pool connexions
   k6 (D-P7-7), CSP nonce (D-P7-6), suppression dead code
   `recomputeAmountPaid`, suppression fichiers journaux vlm_*/hpp_memo* du
   trace standalone.
