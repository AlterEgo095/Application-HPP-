# LEGAL_COMPLIANCE.md — Conformité légale des factures (Phase 3)

> Généré le 2026-12-20. Phase 3 = première phase à impact légal (factures, numérotation, immuabilité).
> Référentiel : PROMPT PHASE 3 §7 (sécurité & conformité) — toutes les exigences sont prouvées par tests.

---

## 1. Numérotation des factures `FAC-YYYY-NNNN`

| Exigence | Implémentation | Preuve |
|---|---|---|
| Numéro unique | Contrainte `@unique` Prisma sur `Invoice.number` | schéma + test doublons |
| Attribué à l'ÉMISSION uniquement (D-P3-1, Option B) | `number = null` tant que DRAFT ; `draftRef = DRAFT-<uuid>` interne ; numéro consommé dans la transaction d'émission | test « DRAFT n'a pas de numéro légal » |
| Séquence continue — zéro trou | `nextSequenceInTx('FAC', year)` DANS `$transaction` (SQLite `connection_limit=1` sérialise — D-P3-8) | **test : 100 émissions consécutives → FAC-…-0001 à 0100, aucun trou** |
| Concurrence sans doublon ni trou | 10 émissions `Promise.all` | **test : 10 numéros distincts conformes** |
| Échec → aucun numéro consommé | PDF généré DANS la transaction ; échec ⇒ throw ⇒ rollback total | **test : PDF défaillant → numéro 0001 conservé pour l'émission suivante** |
| Jamais réutilisé après VOID | Le compteur n'est jamais décrémenté | **test : VOID 0001 → émission suivante = 0002** |
| Nouvelle année → séquence repart à 0001 | Clé `SequenceCounter(type, year)` | schéma @@unique([type, year]) |

## 2. Immuabilité de la facture ISSUED

| Exigence | Implémentation | Preuve |
|---|---|---|
| Aucune mutation après ISSUED | `assertInvoiceMutable()` dans `updateInvoice` + route PATCH → 403 `INVOICE_IMMUTABLE` | test + E2E navigateur (PATCH → 403) |
| Suppression impossible (même DRAFT) | Route DELETE → 403 `DELETE_FORBIDDEN` systématique | E2E navigateur (DELETE → 403) |
| PDF généré une seule fois, figé | `writeFrozenPdf` : refus de réécriture (403 `PDF_ALREADY_FROZEN`) + `chmod 0444` (lecture seule OS) | test : mode 0444 vérifié |
| `pdfHash` (sha256) stocké | `Invoice.pdfHash` + `AuditLog INVOICE_ISSUED {pdfHash}` | test : hash du fichier réel = pdfHash |
| Référence immuable | `number` jamais modifiable après ISSUED | interdit 37 (aucune route de modification du numéro) |

**Conservation** : le fichier PDF figé est conservé pour tous les statuts (ISSUED et VOID — jamais supprimé, jamais régénéré).

## 3. Annulation (VOID)

| Règle | Valeur |
|---|---|
| Transitions autorisées | DRAFT → VOID, ISSUED → VOID (jamais l'inverse, VOID terminal) |
| Motif | Obligatoire, 10-500 caractères → 400 sinon (testé) |
| Numéro conservé | `FAC-*` reste consommé, jamais réutilisé (testé) |
| PDF original conservé (D-P3-4) | `pdfPath` inchangé (testé) |
| PDF VOID séparé | `voidPdfPath = invoices/<year>/<seq>-VOID.pdf` avec bandeau rouge « FACTURE ANNULÉE » + motif + date + mention « le numéro reste consommé » (vérifié visuellement) |
| Exposition client | `/api/portail/invoices/[id]/pdf` sert le VOID (jamais l'original sans bandeau — interdit 41) |
| Paiements liés (D-P3-2) | VOID refusé 409 `PAYMENTS_ATTACHED` tant que des paiements COMPLETED existent — annuler les paiements (ADMIN) d'abord (testé + E2E) |
| Audit | `INVOICE_VOIDED` {number, reason, voidPdfPath} |

## 4. Paiements

| Règle | Valeur |
|---|---|
| Traçabilité | `PAYMENT_RECORDED` audité avec {amount, currency, method, externalRef, invoiceId, orderId, proofPath, newAmountPaid} (testé) |
| `amountPaid` | = SOMME des paiements COMPLETED uniquement (interdit 33) — recalculé en transaction à chaque création/annulation (testé) |
| Solde dépassé | 403 `AMOUNT_EXCEEDS_BALANCE` (testé) |
| Facture déjà réglée | 403 `BALANCE_SETTLED` (testé) |
| Facture VOID | 403 `INVOICE_VOIDED` (testé) |
| Facture DRAFT | 400 `INVOICE_NOT_ISSUED` (testé) |
| Devise (D-P3-3) | Paiement ≠ devise facture → 403 `CURRENCY_MISMATCH` (testé + E2E) |
| Annulation | ADMIN only (RBAC route, E2E : COMMERCIAL → 403, ADMIN → 200), raison ≥ 10 chars, décrément atomique, audit `PAYMENT_CANCELLED` (testé) |
| Hors facture (acompte) | Autorisé — audit sans invoiceId (testé) |
| Ref externe | Obligatoire sauf CASH (testé) |
| Date | `paidAt` ≤ aujourd'hui (400 sinon) |
| Numérotation PAY | `PAY-YYYY-NNNN` séquentiel sans doublon même en concurrence (testé) |

## 5. Devis & commandes (contraintes connexes)

- Devis : numéro `DEV-*` à la création ; après SENT, lignes/client/montants **immuables** (403 `QUOTE_IMMUTABLE` — testé) ; transitions strictes (machine déclarative, 400 `INVALID_TRANSITION` — testé) ; conversion to-order **depuis ACCEPTED uniquement** (403 sinon — interdit 42, testé) ; PDF figé à SENT, conservé à la relance (testé).
- Commandes : machine `PENDING → CONFIRMED → IN_PROGRESS → DELIVERED`, CANCELLED depuis les 3 premiers ; facturation d'une commande CANCELLED → 403 (interdit 44 — testé) ; devis lié doit être ACCEPTED (403 — testé).
- Devise CDF : `exchangeRate` obligatoire (400 `CURRENCY_INVALID` — testé) ; PDF affiche l'équivalent USD au taux stocké.

## 6. Audit — traçabilité complète

Actions auditées (AuditLog) : `QUOTE_CREATED/UPDATED/SENT/ACCEPTED/REFUSED/CANCELLED/RESENT/DUPLICATED/EXPIRED/DELETED/CONVERTED_TO_ORDER`, `PORTAL_QUOTE_ACCEPTED/REFUSED/PDF_ACCESS`, `ORDER_CREATED/UPDATED/CONFIRMED/STARTED/DELIVERED/CANCELLED/DELETED`, `INVOICE_CREATED/UPDATED/ISSUED/VOIDED`, `PORTAL_INVOICE_PDF_ACCESS`, `PAYMENT_RECORDED/CANCELLED`.
Chaque `INVOICE_ISSUED` porte le `pdfHash` (preuve d'intégrité). Toute violation de scope est tracée (`SCOPE_VIOLATION`).

## 7. Durées de conservation (D15)

- Factures + PDF figés + hash : conservés indéfiniment (preuve légale) — backup inclus (B-2 : R2 requis avant GO prod).
- AuditLog : ≥ 5 ans (D15).
- Notifications : purge > 2 ans (Phase 6).

## 8. Lacunes à compléter par la direction (BLOCKERS B-7)

⚠️ **Le PDF facture affiche « NIF : À confirmer » / « RCCM : À confirmer »** tant que la direction n'a pas fourni :
1. Raison sociale légale exacte (ex. « HPP IMPORT-EXPORT SARL »)
2. NIF (numéro d'identification fiscale)
3. RCCM (registre du commerce et du crédit mobilier)
4. Adresse légale complète
5. Coordonnées bancaires / mobile money officielles pour l'en-tête « modalités de paiement »

Ces valeurs se renseignent dans `src/lib/hpp-config.ts` (bloc `legal`) — le PDF les reprend automatiquement. **Une facture émise sans NIF/RCCM réels peut être contestée fiscalement** : fournir ces informations avant la mise en production commerciale.
