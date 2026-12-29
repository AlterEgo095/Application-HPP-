# PHASE 3 PLAN — Devis + Commandes + Paiements + Factures

> Généré le 2026-12-20. Référentiel : PROMPT PHASE 3 (§12).
> Phase critique légale : numérotation immuable, PDF figé, audit complet.

---

## 1. Conditions d'entrée (§1 — 11 items, statut + preuve)

### Audit Phase 2 (4)

| # | Condition | Statut | Preuve |
|---|---|---|---|
| 1 | Lighthouse 8 pages mesuré depuis le VPS + LIGHTHOUSE_REPORT.md | ✅ (avec réserve documentée) | `/opt/HPP-APP/docs/LIGHTHOUSE_REPORT.md` — tableau scores par page (Perf 97-99 sur dashboard RSC…) + note de stabilité NO_FCP du Chrome headless sandbox → re-mesure prévue au déploiement Phase 3 (§6) |
| 2 | D-1 à D-6 complets dans DECISIONS_LOG.md | ✅ | DECISIONS_LOG.md §6 — tableau 6 lignes (raison, alternative écartée, risque, mitigation, ratifiée ✅ 2026-12-20) |
| 3 | Coverage `prisma-scope` + `rbac` + `preview-scope` rapport chiffré | ✅ | PHASE_2_NOTES.md §1.2 : services 88-100 %, 116/116 verts (RBAC = `hpp-rbac.ts` testé via 16 scénarios Playwright + guard unitaires) ; rapport détaillé dans PHASE_2_NOTES §2 |
| 4 | Tests dédiés preview POST → 403 + fusion rollback atomique | ✅ | 16/16 Playwright (02-dedupe, 04-merge-preview-bulk-export, 05-offline-isolation) — preview mutations 403 + audit + merge rollback testés |

### Actions direction (5) — ⏳ toujours en attente (BLOCKERS.md mis à jour)

| # | Condition | Statut | Preuve / impact |
|---|---|---|---|
| 5 | Sentry DSN branché | ⏳ B-1 | Mitigation active : logs pino JSON PM2 + X-Request-Id + Uptime Kuma |
| 6 | R2 credentials + backup offsite | ⏳ B-2 | Mitigation active : backup horaire local + restore-testé (12:00 UTC du jour vérifié sur VPS) |
| 7 | Telegram bot + alertes Kuma | ⏳ B-3 | Mitigation : downtimes enregistrés dans Kuma, détection < 5 s |
| 8 | DNS staging.hpph.net | ⏳ B-4 | **Re-vérifié absent le 2026-12-20 11:45 UTC** (`getent hosts` vide) — tunnel SSH actif |
| 9 | Captures devices réels Phase 2 | ⏳ B-5 | Vérification PWA programmatique complète (LIGHTHOUSE_REPORT §4) |

### Ratifications (2)

| # | Condition | Statut | Preuve |
|---|---|---|---|
| 10 | Budget 200 KB gzip + règle lib > 20 KB | ✅ | DECISIONS_LOG §6 : A-8 confirmé respecté (mesures 193.7-199.6 KB) ; règle lib > 20 KB appliquée en Phase 3 (D-P3-7 : justification `@react-pdf/renderer` server-only) |
| 11 | D-6 (framer-motion → CSS) ratifiée | ✅ | DECISIONS_LOG §6 ligne D-6 « ✅ 2026-12-20 » |

**Décision d'exécution** : les 5 items direction (5-9) sont des **prérequis opérationnels de déploiement prod**, pas des dépendances du développement Phase 3. Sur instruction direction (« vas y » du 2026-12-20), le développement Phase 3 démarre **côté staging** ; les items 5-9 restent **bloquants pour le GO prod** (re-vérification obligatoire avant chaque release prod). BLOCKERS.md §Phase 3 mis à jour.

---

## 2. Décisions tranchées (D-P3-1 à D-P3-7) — ratifiées direction « vas y » 2026-12-20

| # | Décision | Options | Valeur retenue | Justification |
|---|---|---|---|---|
| **D-P3-1** | Numérotation facture | (A) à la création DRAFT · (B) à l'émission ISSUED | **B** (recommandation prompt) | Pas de trou dans la séquence légale ; DRAFT annulé = aucun numéro consommé. DRAFT affiche « Brouillon » + `draftRef` interne `DRAFT-<uuid>` |
| **D-P3-2** | VOID avec paiements liés | (A) autorisé + détache · (B) refusé | **B** (recommandation) | Intégrité financière : annuler d'abord les paiements (ADMIN), puis VOID. Réponse 409 `PAYMENTS_ATTACHED` avec liste |
| **D-P3-3** | Paiement devise différente | (A) convertir · (B) refuser | **B** (recommandation) | Simplicité, zéro conversion partielle → 403 `CURRENCY_MISMATCH` |
| **D-P3-4** | PDF VOID | (A) original conservé + VOID séparé · (B) remplacé | **A** (recommandation) | Original = preuve légale (`pdfPath` inchangé) + `voidPdfPath` avec bandeau « ANNULÉE » + raison |
| **D-P3-5** | Cron daily | (A) route `/api/cron/daily` + crontab VPS · (B) process PM2 | **A** (recommandation) | Simple, pas de process supplémentaire ; protégé par `CRON_SECRET` (Bearer) |
| **D-P3-6** | Nommage champ « numéro » | (A) renommer `number` → `reference` · (B) conserver `number` | **B** — déviation documentée | Le schéma Phase 1 (QR/Order/Shipment/Invoice/SequenceCounter en prod) utilise `number` ; un rename SQLite = rebuild de tables + risque sur le scellé et le code déployé. Sémantique identique, colonne unique indexée. **Le format reste `XXX-YYYY-NNNN` conforme au prompt** |
| **D-P3-7** | Viewer PDF in-app | (A) react-pdf (pdf.js) · (B) viewer natif `<iframe>`/`<object>` sur l'URL d'API | **B** — déviation documentée | pdf.js = ~1 MB worker, risque iOS Safari + budget bundle ; le rendu natif iOS/Android est fiable, 0 KB ajouté au bundle. Le PDF reste servi figé par l'API (immuabilité inchangée) |

Autres précisions d'implémentation (non-déviations) :
- `Payment.status` : `COMPLETED | CANCELLED` (spec). Les statuts Phase 1 (`PENDING/CONFIRMED/REJECTED`) disparaissent — **tables vides en prod (0 ligne vérifiée le 2026-12-20)**, migration sans backfill.
- Méthodes paiement : `M_PESA | ORANGE | AIRTEL | VIREMENT | CASH | AUTRE` (mapping Phase 1 documenté, table vide).
- Quote `validUntil`/`respondedAt` (Phase 1) → remplacés par `expiresAt`/`acceptedAt`+`refusedAt` (table vide).
- Order : machine `PENDING → CONFIRMED → IN_PROGRESS → DELIVERED`, `CANCELLED` depuis PENDING/CONFIRMED/IN_PROGRESS (READY/SHIPPED Phase 1 abandonnés, table vide).

---

## 3. Ordre des livrables (sous-phases)

| Sous-phase | Contenu | Statut |
|---|---|---|
| 3.1 | Prisma : Quote/QuoteLine, Order/OrderLine, Invoice/InvoiceLine, Payment extension + `db push` (0 backfill, tables vides) | en cours |
| 3.2 | Services : `hpp-currency`, `hpp-commerce-transitions`, `hpp-quote-service`, `hpp-order-service`, `hpp-invoice-service`, `hpp-payment-service`, `hpp-pdf` (@react-pdf/renderer server-only), `hpp-cron-daily`, CSV exports | |
| 3.3 | API routes ~55 endpoints (gestion + portail + cron) — RBAC §7.8 | |
| 3.4 | Composants : QuoteRow, QuoteLineEditor, QuoteStatusPill, OrderRow, OrderStatusPill, InvoiceRow, InvoiceStatusPill, PaymentRow, PaymentMethodBadge, CurrencyBadge, TotalSummary, QuoteAcceptDialog, QuoteRefuseDialog, PaymentDialog, InvoiceIssueDialog, InvoiceVoidDialog, PdfViewer (iframe natif) | |
| 3.5 | Pages 16 : gestion quotes (+new/[id]), orders (+new/[id]), invoices ([id]), payments ; portail quotes/[id], orders/[id], invoices/[id], payments | |
| 3.6 | Cron `/api/cron/daily` (expirations devis, relances, overdue) + dashboard KPI 6-9 + à-traiter | |
| 3.7 | Tests : Vitest ≥ 85 % services + tests légaux critiques (100 émissions sans trou, concurrence, rollback, immuabilité, VOID, paiements) + Playwright 18 scénarios | |
| 3.8 | Docs (PHASE_3_NOTES, RBAC_MATRIX 55 endpoints, LEGAL_COMPLIANCE nouveau, LIGHTHOUSE_REPORT, BLOCKERS, DECISIONS_LOG) + déploiement staging → prod | |

## 4. Plan de tests (TDD)

### Tests légaux critiques (Vitest, DB dédiée `db/test-custom.db`)

1. **Numérotation sans trou** : 100 émissions consécutives → `FAC-2026-0001`…`0100`, aucun trou.
2. **Concurrence** : 10 émissions `Promise.all` → 10 numéros distincts sans trou ni doublon.
3. **Rollback émission** : PDF generator qui throw → transaction rollback → aucun numéro consommé, statut reste DRAFT.
4. **Immuabilité ISSUED** : PATCH → 403 `INVOICE_IMMUTABLE` ; DELETE → 403 ; pdfPath/pdfHash inchangés.
5. **VOID** : raison < 10 chars → 400 ; VOID conserve le numéro ; prochaine émission = numéro suivant (pas de réutilisation) ; `voidPdfPath` généré, `pdfPath` original inchangé.
6. **VOID avec paiements** → 409 (D-P3-2).
7. **Paiements** : paiement > solde → 403 ; paiement sur VOID → 403 ; devise différente → 403 ; 3 paiements partiels → badge Payée ; annulation ADMIN décrémente `amountPaid` ; annulation non-ADMIN → 403 ; paiement hors facture autorisé.
8. **Quotes** : transitions invalides → 400 ; modification après SENT → 403 ; conversion to-order depuis non-ACCEPTED → 403 ; duplicate → nouveau numéro DEV ; expiration cron → EXPIRED + notification.
9. **Devise** : CDF sans `exchangeRate` → 400 ; totaux calculés (remise %/fixe + TVA).
10. **Isolation portail** : `withClientScope` sur quotes/orders/invoices/payments — client A ↔ B → 403 (service-level + Playwright).

### Playwright — 18 scénarios (§9.2), data-hpp-* : `quote-row/ref/status/total/line`, `order-row/ref/status`, `invoice-row/ref/status/payment-badge/immutable`, `payment-row/ref/amount`, `pdf-viewer`

## 5. Risques + mitigations

| Risque | Mitigation |
|---|---|
| Trou numérotation | `nextSequenceInTx` DANS la transaction (upsert incrémental SQLite sérialise les écritures) + test 100 émissions + test concurrence 10 |
| Facture ISSUED modifiable | `assertInvoiceMutable()` dans chaque route de mutation + PATCH/DELETE → 403 + test |
| PDF régénéré | PDF généré 1× à l'issue (ou au send devis) → `pdfPath`+`pdfHash` figés ; aucune route de régénération |
| Échec PDF après numéro | Génération PDF AVANT l'update final dans la même transaction → tout échec = rollback global (0 numéro consommé) |
| Devise mixte | Validation zod stricte : CDF ⇒ `exchangeRate` requis ; paiement devise ≠ facture → 403 |
| Bundle > 200 KB | PDF généré **server-side uniquement** (`@react-pdf/renderer` jamais dans le bundle client) ; viewer natif 0 KB (D-P3-7) ; `@react-pdf/renderer` lib > 20 KB justifiée ici (server-only, 0 impact client) |
| Crashes @react-pdf/renderer sous Next 16 | Ajout `serverExternalPackages`, génération en API route runtime nodejs, test de génération avant intégration UI |

## 6. Confirmation conditions d'entrée

Voir §1 — 6/11 ✅ avec preuve, 5/11 ⏳ (direction, bloquants pour la release prod uniquement, non pour le développement staging). Mesure Lighthouse 16 pages Phase 3 → au déploiement staging (§3.8).
