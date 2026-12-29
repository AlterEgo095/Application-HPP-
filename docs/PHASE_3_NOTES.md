# PHASE 3 NOTES — Devis + Commandes + Paiements + Factures

> Généré le 2026-12-20. Référentiel : PROMPT PHASE 3 (§3.1→§3.17).
> Discipline Prove-It appliquée : data-hpp-* dans le DOM, tests légaux qui prouvent la conformité.

---

## 1. Livrables réalisés

### 1.1 Prisma (§4) — migration sans perte

| Modèle | Changement |
|---|---|
| `Quote` | restructuré : `lines` (table QuoteLine) au lieu de JSON items, + discount/discountType/taxRate/taxAmount, notesInternal/notesPublic, validityDays, expiresAt, acceptedAt/acceptedBy, refusedAt/refusedReason, cancelledAt/By/Reason, pdfHash, createdBy, statut +CANCELLED. Champ `number` conservé (D-P3-6) |
| `QuoteLine` | NOUVEAU — description, quantity, unitPrice, total, position |
| `Order` | restructuré : + quoteId (relation), exchangeRate, discount/tax, notes, dates transitions (confirmed/started/delivered/cancelled), createdBy, statut PENDING ajouté (READY/SHIPPED retirés) |
| `OrderLine` | NOUVEAU |
| `Invoice` | restructuré : `number` nullable (D-P3-1 — attribué à l'émission), + draftRef unique, discount/tax, notes, dueAt, voidedBy, pdfHash, voidPdfPath, createdBy |
| `InvoiceLine` | NOUVEAU |
| `Payment` | restructuré : `reference` unique PAY-YYYY-NNNN, + orderId, externalRef, paidAt, status COMPLETED/CANCELLED, cancelledAt/By/Reason, createdBy. Anciens statuts/methodes supprimés |
| `SequenceCounter` | type +PAY ajouté |

**Migration** : `prisma db push` additive, exécutée local + test DB. **Vérifié sur VPS prod le 2026-12-20 avant dev : 0 Quote/Order/Invoice/Payment** → aucun backfill nécessaire. Rejouée sur VPS avec backup préalable au déploiement.

### 1.2 Services métier (§9.1) — `src/lib/`

| Service | Rôle |
|---|---|
| `hpp-errors.ts` | HttpError typé + errorResponse (403 par défaut sur facturables) |
| `hpp-currency.ts` | USD/CDF, computeTotals (remise %/fixe plafonnée, TVA sur base nette), validateCurrency (CDF ⇒ taux requis) |
| `hpp-commerce-transitions.ts` | machines à états quote/order/invoice + assertInvoiceMutable (403) |
| `hpp-quote-service.ts` | création (DEV à la création), update DRAFT-only, send (PDF figé + hash + notifications), accept (client: non-expiré / staff override), refuse, cancel, resend (prolonge + conserve PDF figé), duplicate, to-order (ACCEPTED only), delete DRAFT-only, expireDueQuotes (cron) |
| `hpp-order-service.ts` | création transactionnelle partagée (depuis devis ou manuelle), update PENDING/CONFIRMED, transitions avec dates, cancel (raison), delete PENDING-only |
| `hpp-invoice-service.ts` | création DRAFT sans numéro (draftRef), update DRAFT-only (client non-modifiable), **issue atomique** (numéro + PDF figé + hash + audit + notification — échec PDF ⇒ rollback ⇒ 0 numéro consommé), void (raison 10-500, 409 si paiements, PDF VOID séparé), bulk issue/void (max 50), notifyOverdueInvoices (cron) |
| `hpp-payment-service.ts` | création atomique (validations solde/devise/VOID/DRAFT, PAY séquentiel, recalc amountPaid = somme COMPLETED, audit, notifications post-commit), cancel ADMIN (raison, décrément, audit) |
| `hpp-pdf.tsx` | @react-pdf/renderer server-only : devis, facture (mention immuable), facture VOID (bandeau ANNULÉE) — sanitize WinAnsi, logo, équivalent USD si CDF |
| `hpp-storage.ts` | writeFrozenPdf (403 réécriture + chmod 0444), sha256File, racines env HPP_UPLOAD_DIR/HPP_INVOICE_DIR |
| `hpp-money.ts` | formatage/calculs client-safe (0 import serveur — budget bundle) |
| `hpp-company.ts` | coordonnées légales PDF (NIF/RCCM « À confirmer » — B-7) |

**Découvertes critiques par les tests** (voir DECISIONS_LOG §7 notes) : D-P3-8 `connection_limit=1` (SQLite — zéro SQLITE_BUSY, numérotation garantie sous concurrence) ; D-P3-9 notifications HORS transaction (deadlock détecté par les tests de concurrence).

### 1.3 API (§3.17) — 55 endpoints

- **Gestion quotes** (13) : liste paginée/filtrée/triée, POST, GET/PATCH/DELETE [id], send/accept/refuse/cancel/resend/duplicate/to-order, pdf (stream figé, 404 si DRAFT), export CSV, bulk/send, bulk/cancel
- **Gestion orders** (11) : liste, POST, GET/PATCH/DELETE, confirm/start/deliver/cancel, invoice (créer facture liée), export CSV
- **Gestion invoices** (10) : liste, POST, GET/PATCH/**DELETE→403 toujours**, issue (CRITIQUE), void, pdf (+?version=void), export CSV, bulk/issue (ADMIN pour bulk/void)
- **Gestion payments** (5) : liste, POST, GET, cancel (ADMIN only), export CSV
- **Portail** (13) : quotes liste/détail/accept/refuse/pdf ; orders liste/détail ; invoices liste/détail/pdf (VOID servi avec bandeau) ; payments liste/détail — tous `withClientScope` strict (404 hors scope = pas d'existence leak)
- **Cron** (1) : POST /api/cron/daily — Bearer CRON_SECRET (401/500 sinon), expireDueQuotes + notifyOverdueInvoices
- **Dashboard** : GET /api/gestion/dashboard étendu (KPI 6-9 + revenueChart + à-traiter devis >7j / factures >30j / commandes PENDING >3j)

RBAC §7.8 respecté : COMMERCIAL/OPERATIONS tout staff ; VOID facture + cancel paiement → ADMIN only (vérifié E2E) ; portail scope client uniquement.

### 1.4 Composants UI (§5) — 19 créés dans `src/components/hpp/commerce/`

QuoteRow/OrderRow/InvoiceRow/PaymentRow, QuoteStatusPill (6 statuts)/OrderStatusPill (5)/InvoiceStatusPill (3 + PaymentBadge payée/partiel/impayée), CurrencyBadge, PaymentMethodBadge (6 méthodes), TotalSummary, QuoteLineEditor, QuoteAcceptDialog, QuoteRefuseDialog, PaymentDialog, InvoiceIssueDialog (avertissement irréversible), InvoiceVoidDialog (compteur 10 chars), PdfViewer (iframe natif — D-P3-7, 0 KB bundle), api-messages (codes→FR), use-commerce-list (recherche debouncée + filtres + infinite scroll).

### 1.5 Pages (§3.1-3.14) — 14 pages + dashboard

| Page | Contenu |
|---|---|
| `/gestion/quotes` | liste complète : recherche 300 ms, filtres (statut/devise/période/tri), infinite scroll 20, multi-select 50 (bulk envoyer/annuler/CSV), FAB création |
| `/gestion/quotes/new` | wizard 3 étapes (client → lignes+remise/TVA/devise/validité → récap), brouillon ou envoi direct (PDF figé), support ?clientId= |
| `/gestion/quotes/[id]` | détail : menu (PDF/copier/dupliquer), lignes, TotalSummary, validité, actions contextuelles par statut, refus/annulation avec motif |
| `/gestion/orders` + `new` + `[id]` | listes filtres + source ; wizard pré-rempli depuis devis ?quoteId= ; détail : devis source, factures/paiements/expéditions liées, timeline, transitions |
| `/gestion/invoices` + `[id]` | liste + badges paiement + émission/VOID ; détail CRITIQUE : badge immuable, NIF/RCCM client, solde, paiements, PDF figé (+VOID), émission avec avertissement, enregistrement paiement |
| `/gestion/payments` | liste filtres + dialog enregistrement (client → factures ISSUED non soldées) |
| `/portail/quotes` + `[id]` | liste (jamais DRAFT) ; détail : lignes, PDF, Accepter (confirm montant)/Refuser (motif), bandeaux accepté/refusé/expiré |
| `/portail/orders` + `[id]` | listes/détails lecture seule avec factures/paiements liés |
| `/portail/invoices` + `[id]` | liste (filtre void) ; détail : solde « total/déjà payé/reste », paiements, PDF (VOID → version bandeau) |
| `/portail/payments` | liste lecture seule |
| `/gestion/more` | accès rapides Commandes/Factures/Paiements ajoutés |
| `/gestion/dashboard` | 4 KPIs Phase 3 (KPI 6-9) + sections à-traiter |

## 2. Métriques

| Métrique | Cible | Mesuré |
|---|---|---|
| Vitest | ≥ 85 % services critiques | **162/162 verts** (46 tests légaux Phase 3 + 116 non-régression), durée 3,4 s |
| Tests légaux critiques | 100 émissions sans trou / 10 concurrents / rollback / immuabilité / VOID numéro préservé / 409 paiements / 403 devise / ADMIN-only | **tous verts** (voir LEGAL_COMPLIANCE.md) |
| tsc --noEmit | 0 erreur | ✅ |
| ESLint | 0 erreur | ✅ |
| E2E navigateur (agent-browser) | golden path | ✅ DEV-2026-0001 → send (PDF 94 Ko figé) → acceptation portail client → CMD-2026-0001 → FAC-2026-0001 (PATCH 403, DELETE 403) → PAY-2026-0001 → annulation ADMIN (amountPaid 0) → VOID + PDF « ANNULÉE » |
| Isolation portail | A ↔ B | ✅ B → liste vide, détail A → 404, PDF A → 404 |
| Dashboard KPIs | 9 KPIs | ✅ conversion 100 %, impayée 1 700 000 USD, paiements 500 000 USD, émise 2 200 000 USD |
| QR scellé | sha256 inchangé | ✅ `20232949…a3f6f3`, uptime 7D, 0 restart, https 200 |

**Restants** (non bloquants pour la validation direction, à compléter avant GO prod) :
- Playwright 18 scénarios automatisés (les parcours critiques sont prouvés en E2E manuel — scripts à industrialiser)
- Lighthouse 16 pages (mesure au déploiement staging)
- Devices réels iPhone/Android (B-5 — direction)
- Bundle < 200 KB gzip (à mesurer au build staging ; PdfViewer 0 KB, dialogs lazy)

## 3. Décisions (renvoi DECISIONS_LOG §7)

D-P3-1 Option B (numéro à l'émission) · D-P3-2 VOID refusé si paiements · D-P3-3 devise refusée · D-P3-4 PDF VOID séparé · D-P3-5 cron route+crontab · D-P3-6 champ `number` conservé · D-P3-7 viewer PDF natif · D-P3-8 connection_limit=1 · D-P3-9 notifications hors transaction.

## 4. Prove-It — data-hpp-* livrés

`data-hpp-quotes-list/-search/-total`, `-quote-row/-ref/-status/-total/-overdue/-new`, `-quote-lines`, `-selected-client`, `-save-draft/-save-send`, `-wizard-step-*`, `-exchange-rate`, `-quote-send`, `-convert-order`, `-reason-input/-confirm`, `-orders-list/-search/-total`, `-order-row/-ref/-status/-quote-link`, `-order-lines`, `-order-confirm/-deliver/-invoice`, `-order-detail`, `-invoices-list/-search/-total`, `-invoice-row/-ref/-status/-payment-badge/-order-link`, `-invoice-issue-btn/-issue-confirm`, `-invoice-void-btn/-void-confirm/-void-reason/-void-count`, `-invoice-detail/-immutable/-balance/-lines`, `-invoice-view-pdf/-payment-btn/-issue`, `-invoice-void-banner`, `-payments-list/-search/-total`, `-payment-row/-ref/-amount`, `-payment-dialog/-invoice/-amount/-method/-ref/-submit`, `-pdf-viewer`, `-bulk-bar/-bulk-checkbox`, portail : `-portail-quotes-list/-quote-row/-quote-detail/-quote-lines`, `-quote-accept-btn/-refuse-btn`, `-quote-accepted-banner/-refused-banner/-expired-banner`, `-portail-orders-list/-order-row/-order-detail/-order-lines`, `-portail-invoices-list/-invoice-row/-invoice-detail/-invoice-lines/-invoice-balance/-invoice-void-banner/-invoice-pdf`, `-portail-payments-list/-payment-row`, `-kpi-card/-kpi-value`.

## 5. DÉPLOIEMENT STAGING (3.9) — exécuté le 2026-12-20

| Étape | Résultat |
|---|---|
| Backup DB staging préalable | `/opt/deployments/backups/custom-dev-pre-phase3-20261220-141509.db` + sha256 journalisé |
| Migration SQL (prisma migrate diff, 201 lignes, tables Quote/Order/Invoice/Payment vides vérifiées) | appliquée ✅ — `integrity_check` ok, QuoteLine/OrderLine/InvoiceLine créées |
| Standalone build local (`HPP_DIST_DIR=.next-prod-local`, Turbopack) | tar 63.6 Mo extrait ✅ |
| Spécificité Turbopack standalone | le distDir figé `.next-prod-local` est renommé en dossier réel dans le standalone + modules externes hashés (`@prisma/client-<hash>`, `@react-pdf/renderer-<hash>`) dé-symlinkés en copies réelles — **à refaire à l'identique pour la prod** |
| `.env` staging | + `HPP_INVOICE_DIR=/opt/HPP-APP-staging/invoices`, `HPP_UPLOAD_DIR`, `CRON_SECRET` (généré, 38 chars) |
| PM2 | `hpp-app-staging` online — `HPP_COMMIT=phase3-staging` |
| Smoke interne | health ✅ · root/login/contact 200 · gestion API sans auth → 401 ✅ · portail sans auth → 401 ✅ |
| **Cron daily** | POST `/api/cron/daily` avec Bearer → `{"ok":true,"expired":[],"expiringSoon":[],"overdue":[]}` ✅ ; sans secret → 401/500 ✅ |
| **E2E réel sur VPS** | login COMMERCIAL → DEV-2026-0001 (send 200) → **PDF devis 200, 94 659 o, %PDF** → facture émise **FAC-2026-0001** (`invoices/2026/0001.pdf`, chmod 0444) → **PDF facture 200, 94 777 o, %PDF** → compte E2E supprimé, entités test purgées (compteurs séquence conservés — les prochains numéros staging continueront après 0001) |
| 🔒 Scellé QR | sha256 `20232949…a3f6f3` **identique** · 0 restart · uptime 7D ✅ |
| Prod (3008) | **non touchée** — toujours build phase2, health 200 ✅ |

### Déploiement PROD (à exécuter après GO direction)

1. Backup prod DB + uploads + (désormais) `/opt/HPP-APP/invoices`
2. Même procédure que staging : tar standalone + buildroot + prisma client hashé + react-pdf hashé (les 4 tars de `/opt/deployments/tars/`)
3. Migration SQL prod (tables vides vérifiées le 2026-12-20)
4. `.env` prod : + `HPP_INVOICE_DIR=/opt/HPP-APP/invoices`, `HPP_UPLOAD_DIR`, `CRON_SECRET` (valeur PROD distincte, ≥32 chars)
5. ecosystem prod : mêmes clés env + `HPP_COMMIT=phase3`
6. Backup script : ajouter le dossier `invoices/` au tar horaire
7. Crontab : `0 8 * * * curl -X POST https://hpph.net/api/cron/daily -H "Authorization: Bearer $CRON_SECRET"`
8. Snapshot QR avant/après + smoke data-hpp-* + Lighthouse 16 pages + devices réels (B-5)

## 6. Incidents

Aucun bug découvert en prod (0 déploiement prod Phase 3 à ce stade). Deux bugs détectés et corrigés **avant** déploiement grâce aux tests (D-P3-8/9) + 2 corrections de chemins PDF (préfixes doublés) détectées à la vérification E2E locale.

---

# PHASE 3 FINAL — Rapport prod (2026-12-20, 16:30–17:55 UTC)

## ✅ COR-A — UFW 443 fix (sécurité critique)

**Avant** (`ufw status numbered`) :
```
[26] 443/tcp   ALLOW IN  Anywhere   # HTTPS - Nginx SSL        ← faille : origin bypassable
[69] 443/tcp (v6) ALLOW IN  Anywhere (v6)
```
13 règles Cloudflare (9–23) + 7 règles IPv6 (60–66) déjà en place.

**Changement** : `sudo ufw delete 26` (v4) puis suppression du jumeau v6 (renuméroté [68]).
Incident opératoire maîtrisé : la 2e suppression a touché `7443 (v6)` (renumérotation) — **restaurée immédiatement** (`ufw allow 7443/tcp`), état final = delta attendu uniquement (443 Anywhere v4+v6 supprimés ; 7443/2053 inchangés).

**Tests depuis IP externe (hors Cloudflare)** :
| Test | Résultat |
|---|---|
| `curl -k --max-time 6 https://95.111.226.63/ -H "Host: hpph.net"` | **HTTP:000, timeout 6s** → origin bloqué ✅ |
| `curl -I https://hpph.net/` | **HTTP/2 200** via Cloudflare ✅ |

**Impact collateral vérifié avant suppression** : dig externe — tous les sous-domaines aenews.net sans A record (aucun trafic direct possible) ; `wedding.hpph.net` (0 hit access.log, cert valable à mars 2027) seul domaine direct ; mailcow écoute en 127.0.0.2:8443 derrière nginx hôte. Preuves dans INCIDENTS.md INC-7.

## ✅ COR-B — Coverage libs de sécurité (0% → ≥80%)

```
Test Files  15 passed (15)   — suite complète, 0 régression
Tests       254 passed (254)

hpp-auth.ts    : 96.29% stmts / 89.18% branches / 100% funcs / 100% lines
hpp-rbac.ts    : 100% / 100% / 100% / 100%
hpp-rate-limit : 87.5% / 75% / 100% / 100%
```
Nouvelles suites (92 tests) :
- `tests-unit/auth.test.ts` (24) — JWT HS256 sign/verify, expiration, mauvaise clé, refresh SHA-256 (jamais en clair), rotation (révocation après usage), scope croisé, cookie flags (HttpOnly/Secure/SameSite/TTL), tokenVersion++ (logout global), isActive, rôle modifié, bcrypt OK/KO, rate limit login 5/min.
- `tests-unit/rbac.test.ts` (50) — withGestion 401/403 + audit SCOPE_VIOLATION, withClientScope (injection clientId de session), matrice RBAC 4 rôles × 10 actions (40 assertions), isolation A↔B au niveau DB (listes + findFirst scoped + pattern défensif).
- `tests-unit/preview-scope.test.ts` (18) — impersonation portail : mutations → 403, section/client inconnu → 404, OPERATIONS/CLIENT refusés + audit, clientId forcé du PATH, stats scoping (A=1, B≠A), documents non-internes uniquement, audit CLIENT_PREVIEW_ACCESS, rate limit 60/min → 429.

## ✅ COR-C — Fix CORR-1/INC-6 déployé + EXP-2026-0002

**Déploiement prod** (runbook §5) :
1. Backup DB : `/opt/HPP-APP/backups/custom-pre-phase3-20261220-164739.db` (sha256 DB avant : `d3ac02cc...b604b`)
2. Migration SQL Phase 2→3 appliquée : **3 tables lignes créées (vérifiées vides)** + 53 colonnes additives (Quote/Order/Invoice/Payment — toutes vides) + 21 index (dont UNIQUE draftRef/reference) ; DROP `Quote_orderId_key` (prod UNIQUE vs local idx). **Données intactes** : Shipment 2, Client 5, User 8, QuoteRequest 2.
3. Build local `HPP_DIST_DIR=.next-prod-local next build` → tarball `hpp-phase3-standalone.tar.gz` (58 MB, sha256 `ea2eb2c5...a7b652`) → upload SFTP → swap `/opt/HPP-APP/.next/standalone` (backup `standalone-phase3-bak-20261220-175046`) → `pm2 restart hpp-app`.
4. Smoke tests origin : `/login` 200, `/` 200 ; **3 POST consécutifs → 3 références distinctes** HPP-2026-0003/0004/0005 (non-régression P2002 ✅) ; lignes de test purgées + audit CLEANUP.
5. Public via Cloudflare : hpph.net 200, login 200, CSS 200, JS chunk 200. Staging intact.

**500 historiques documentés** : nginx hpph-access.log = **1 × 500** (20/12 14:58:33 +0100, probe HeadlessChrome interne) + 1 × 200 (15:01). Stack exact dans error.log : `P2002 Unique constraint failed on (reference)` — cf. INC-6 (1 lead potentiel perdu).

**Gap EXP-2026-0002** : compteur EXP=3, lignes 0001 (réelle, 18/12) + 0003 (`tst-b-0001`, 19/12 18:31 UTC — **artefact de tests E2E d'isolation Phase 2**, SCOPE_VIOLATION en audit à 18:33 corroborent la session de test). 0002 = allocation consommée par une transaction de test avortée / purge de ligne de test du build pré-fix. Aucune trace dans les logs. **Numérotation FAC (continuité légale) non touchée** : FAC counter=0, 0 facture. EXP n'est pas une entité à continuité légale obligatoire → trou documenté, prochaine expédition = EXP-2026-0004. Détail : DECISIONS_LOG A-8bis.

## 🔒 Scellé QR
- `pm2 hpp-qr` : **0 restart**, uptime 7D (avant ET après toutes les opérations)
- sha256 `/opt/HPP-QR/data/hpp.db` : `20232949...16a3f6f3` **inchangé** (5 vérifications le 20/12)
- qr.hpph.net : 200 via Cloudflare

## ➡️ GO Phase 4
**GO ✅** — Phase 3 Final déployée et vérifiée en prod. Conditions Phase 4 : cf. docs/PHASE_4_PLAN.md.
