# PHASE 8E PLAN — Rich Text Editor + Corrections + Variables

> 2026-12-24 · Prérequis : **R-8E-0 ✅ (6/6 gates verts)** · Décisions D-P8E-1..4 + B-9 ①..⑤ ratifiées (DECISIONS_LOG).
> Durée estimée : 22 h dev + 1 jour déploiement. **Pas de code 8E avant GO direction sur ce plan.**

## Ordre d'implémentation

```
8E-1  TipTap + resolveVariables + modèles TextTemplate/TextVersion      (~8h)
8E-2  Templates texte + historique versions + UI                        (~6h)
8E-3  IA correction (rule-based baseline + in-house optionnel)          (~4h)
8E-4  Câblage + Lighthouse + devices                                    (~4h)
Déploiement staging → prod (backup + migration + smoke + rollback)      (~1j)
```

## Livrables détaillés

### 8E-1
- **Modèles Prisma additifs** (`prisma/schema.prisma`) : `TextTemplate` (name, category ∈ 5, content HTML sanitizé, isDefault, createdBy + `@@index([category])`) · `TextVersion` (entityType ∈ QUOTE|INVOICE|ORDER|CLIENT_NOTE, entityId, field, content, version, createdBy + 2 index). Migration SQL additive `deploy-vps/phase8E-migration.sql`.
- **`src/lib/hpp-variables.ts`** : `resolveVariables(template, context)` — **extension du système 8A existant** (`buildTemplateVariables` + regex `{{...}}`), ajout `order.reference`, `shipment.reference`, `date.due` ; whitelist seule ; inconnu → `''` + audit `VARIABLE_UNKNOWN` (key+entityType+entityId, sans valeur) ; jamais d'éval.
- **`src/components/ui/RichTextEditor.tsx`** : TipTap (@tiptap/react + starter-kit + link + placeholder), dynamic import ; toolbar b/i/u, listes, H2/H3, liens, picker `{{...}}`, bouton IA ; sanitization client pre-save + **serveur pre-DB obligatoire** (réutilise `sanitizeTemplateHtml`) ; dark mode ; placeholder FR.
- **Cap notesPublic 4000 chars** (B-9-3) sur Quote/Invoice/Order zod.
- **Hygiène** : suppression `@mdxeditor/editor` (B-9-4) → élimine la 1 vuln low (`diff@5.2.0`).
- Tests : Vitest resolveVariables (connues/inconnue/XSS échappé) + sanitization (`<script>`, `<img onerror>`, `<iframe>`, onclick, `javascript:`) ; Playwright 4 scénarios.

### 8E-2
- API 5 endpoints `text-templates` (GET liste+filtre, POST, GET/[id], PATCH/[id], DELETE=archivage soft) — write ADMIN, read ADMIN+COMMERCIAL, audit `TEXT_TEMPLATE_CREATED/UPDATED/ARCHIVED` ; isDefault unique/catégorie en tx.
- API 2 endpoints `text-versions/[entityType]/[entityId]` (GET 10 dernières, POST restore → nouvelle version) — staff only, audit `TEXT_VERSION_RESTORED`.
- Versionnage : save notesPublic/notesInternal (Quote/Invoice/Order) + ClientNote → `TextVersion` si contenu ≠ dernière ; **TTL 10** purge dans `hpp-purge.ts` (cron daily).
- UI `/gestion/more/text-templates` (liste par catégorie, éditeur TipTap, preview, "Insérer dans devis/facture/commande") + carte dans `/gestion/more` ; `<TextVersionHistory />` BottomSheet.
- Tests : Vitest CRUD/soft-delete/isDefault/TTL/restore ; Playwright 3 scénarios (créer+insérer, 3 éditions→3 versions→restore, immuabilité anciens documents).

### 8E-3
- **`src/lib/hpp-ai-assistant.ts`** : `correctText(text, {tone?})` / `rephraseText(text, {length?})` → `{result, changes?, fallbackUsed, iaAvailable}`.
  - Baseline rule-based **toujours disponible** (majuscules début phrase, ponctuation, espaces doubles).
  - IA in-house `z-ai-web-dev-sdk` **backend only**, activée après **test fonctionnel préalable** (B-9-5 : import + 1 appel réel) ; prompt « correcteur professionnel » ; **payload = texte brut uniquement, 0 PII**, variables `{{...}}` jamais pré-résolues ; timeout 10 s ; KO → fallback silencieux.
- API `POST /api/gestion/ai/correct` + `/rephrase` — `withGestion(['ADMIN','COMMERCIAL'])`, bucket rate-limit **10/min/user**, audit `AI_CORRECTION_REQUEST {textLength, fallbackUsed, iaAvailable}` sans contenu.
- UI : bouton « Corriger » dans RichTextEditor (sélection → spinner → remplacement ; fallback → toast « mode basique »).
- Tests : Vitest mocks IA/fallback/0-PII payload/429 ; Playwright 2 scénarios.

### 8E-4
- Câblage : `/gestion/more` carte · `quotes/[id]`, `invoices/[id]`, `orders/[id]` (DRAFT uniquement) notes publiques TipTap + historique + IA · `/gestion/more/templates` éditeur enrichi · **portail** : rendu HTML sanitizé (contenu déjà sanitizé serveur ; double sanitization couche API portail).
- PDF : `generateInvoicePdf` / `generateQuotePdf` → notes via renderer lignes (variante `htmlToPdfLines`, caps dédiés notes) + `resolveVariables` — **nouveaux PDFs uniquement**, PDFs émis intacts (fallback strict texte brut si HTML absolu).
- Lighthouse ≥ 90 (3 pages) · bundle ≤ 250 KB gzip par page (TipTap chunk séparé) · devices 390×844 + 360×800.

## Risques majeurs & parades

| Risque | Parade |
|---|---|
| XSS via HTML | DOMPurify serveur à la sauvegarde (whitelist 8A) + tests + E2E injection |
| PII au LLM | payload texte brut seul ; audit sans contenu ; jamais pré-résoudre variables |
| Bundle > 250 KB | TipTap dynamic import strict ; mesure par page à chaque sous-phase ; STOP si dépassement |
| Récidive INC-12 | jsdom 27.4.0 intouché ; TipTap client-only ; IA via SDK déjà présent ; smoke cron daily post-deploy |
| Régression PDF Phase 3 | E2E facture fallback historique inchangée (comparaison hash fixture) |
| IA indisponible | rule-based baseline permanente — zéro blocage fonctionnel |

## Rollback (prêt avant chaque sous-phase)

- Backup DB : `custom.db-pre-phase8E-<ts>` (+ snapshot WAL) avant migration additive.
- Tarball workspace pré-8E-1 (post R-8E-0, état 8C validé).
- Prod : standalone `hpp-standalone-pre8E-<ts>` + procédure stop→rm→mv→restart (pattern 8A/8C).
- QR : sha256 vérifié avant/après chaque déploiement (jamais touché).

## Gates finaux (GO 8E)

Vitest 797+nouveaux (≥85 % coverage services 8E) · Playwright 45+nouveaux = 54+ · TSC 0 · Lint 0 · audit 0/0/0 (0 low après suppression @mdxeditor) · bundle ≤ 250 KB · Lighthouse ≥ 90 · QR scellé intact · cron daily OK · PDFs émis inchangés · docs (PLAN/NOTES/RBAC_MATRIX/DECISIONS_LOG/INCIDENTS) à jour.
