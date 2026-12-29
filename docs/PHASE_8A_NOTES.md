# PHASE 8A NOTES — Templates de documents + Signature scellée + En-têtes

> Exécutée le 2026-12-22 après GO direction. Plan : `docs/PHASE_8A_PLAN.md` ·
> Prompt §3 · Décisions : `DECISIONS_LOG.md` §D-P8A-1.

## 1. Ce qui est livré

### Modèles (additifs — zéro collision, interdit §2.2)
| Modèle | Rôle | Garde-fous |
|---|---|---|
| `DocumentTemplate` | versionné par docType (QUOTE/INVOICE/ANNEX), 1 ACTIF max/docType | activation exclusive en tx (ancien actif → ARCHIVED), jamais de hard delete |
| `DocumentSignature` | image signature scellée | sha256 à l'upload, fichier **figé 0444**, revérifié à chaque rendu — JAMAIS supprimée (archivage `isActive=false`) |
| `DocumentHeader` | bibliothèque d'en-têtes/pieds réutilisables | HTML **sanitizé DOMPurify serveur** ; les templates COPIENT le HTML (éditions ultérieures sans effet sur documents générés) |

Migration prod : `deploy-vps/phase8A-migration.sql` (additive, BEGIN/COMMIT,
**rejouée avec succès from scratch** sur copie locale — integrity_check ok).

### Service — `src/lib/hpp-document-templates.ts`
- `resolveDocumentContext(docType)` : template ACTIVE + signature + HTML →
  **fallback strict** : sans template actif ⇒ `null` ⇒ rendu Phase 3 à l'octet près.
- `sanitizeTemplateHtml()` : whitelist DOMPurify (pas de script/img/iframe) ;
  **test XSS vérifié** : `<script><img onerror>` → `<p>ok</p>`.
- `htmlToPdfLines()` : HTML sanitizé → lignes react-pdf stylées (b/i/u, listes,
  variables `{{…}}` substituées en texte brut — aucune injection possible).
- `saveSignatureUpload()` : magic bytes PNG + alpha requis + ≥800 px + ≤1 Mo →
  `writeFrozenPdf` (0444) + sceau sha256 + audit `SIGNATURE_UPLOADED`.
- `verifySignatureSeal()` : re-hash du fichier à CHAQUE rendu ;
  mismatch ⇒ `SIGNATURE_SEAL_BROKEN` ⇒ émission bloquée, **aucun numéro consommé**
  (prouvé : fichier altéré → 500, rollback, restauration → émission OK).

### PDF — `hpp-pdf.tsx` (fallback invariant)
- `renderQuotePdf/renderInvoicePdf/renderVoidInvoicePdf(d, ctx?)` — le `ctx` est
  **pré-résolu hors transaction** (`prewarmDocumentContext`, D-P7.5-8) puis passé
  aux renderers ; sans template actif, `ctx=null` ⇒ arbre JSX identique (immutabilité
  des rendus pré-8A, couverte par les suites 441).
- Layout piloté par `layout` JSON : logo on/off, couleur d'accent, bandeau
  NIF/RCCM, pied légal, modalités paiement, CGV, bloc signature (image + libellé +
  hauteur pt). Bandeau d'en-tête additionnel sous l'entête société ; lignes de
  pied additionnelles au-dessus du pied légal.

### Endpoints (ADMIN pour les écritures, staff en lecture)
`/api/gestion/templates` (GET/POST) · `/api/gestion/templates/[id]`
(GET/PATCH/DELETE→archive) · `/duplicate` · `/preview` (stateless, ne crée rien)
· `/api/gestion/signatures` (GET/POST multipart scellé) · `[id]` (DELETE=archive)
· `[id]/image` (GET avec vérification sceau, 409 si altéré) · `/api/gestion/headers`
(GET/POST) · `[id]` (PATCH/DELETE) · `/api/gestion/logos` (GET/POST scellé).

Audit : `TEMPLATE_CREATED/UPDATED/ACTIVATED/ARCHIVED/DUPLICATED`,
`SIGNATURE_UPLOADED/SIGNATURE_ARCHIVED`, `HEADER_CREATED/UPDATED/DELETED`,
`LOGO_UPLOADED` — 12 actions, aucune collision (vérifié sur les 92+ existantes).

### UI — `/gestion/more/templates`
Signatures (upload + aperçu + badge sha256) · Logos (upload scellé) · En-têtes
(création + « Utiliser ») · Templates (liste groupée, badge **ACTIF vN**,
éditeur guidé avec switches/couleur/signature/hauteur/HTML, **Aperçu PDF live**,
Activer/Dupliquer/Archiver avec confirmations). Carte « Modèles » ajoutée dans
/gestion/more. **Bandeau « Template actif vN »** dans le BottomSheet d'émission
facture + zone Envoyer devis (si aucun template → statu quo).

## 2. Chantier 0 (dette P0) — TERMINÉ
1. **Toasts** : 100 appels `use-toast` → sonner (codemod précis, parenthèses
   réparées) ; radix supprimé ; **Toaster sonner monté dans le layout racine
   (bug « toasts muets » corrigé)**.
2. **npm** : `sharp@0.35.6`, `@mdxeditor/editor@4.6.5` — Vitest 441/441 après.
3. Staging : abandonné (D-P8-7 prod-direct).
4. Scripts npm + lint 0/0 (2 vraies violations react-hooks v6 corrigées au passage).

## 3. Preuves (API + navigateur, dev local)
| Preuve | Résultat |
|---|---|
| Upload signature QA (PNG alpha 900×300) | scellée sha256 `30c67c46…`, fichier 0444 |
| Sanitization XSS | script/img strippés |
| Template ACTIF + émission | FAC-2026-0061 : **105 757 octets** (signature+bandeau) vs 0060 fallback **94 778** |
| Rendu visuel (rastérisation PDF) | bandeau « HPP QA » + **bloc signature + « La Directrice »** présents |
| Sceau altéré | émission **bloquée**, rollback, aucun numéro consommé ; restauration → FAC-2026-0062 OK |
| Archive template | FAC-2026-0063 en rendu historique |
| Bandeau émission UI | « Template actif : Facture officielle HPP v1 (v1) » dans le BottomSheet |
| Suites | **TSC 0 · lint 0/0 · Vitest 441/441 · Playwright 36/36** |

## 4. Incidents de session (sans impact prod)
- **DB dev corrompue** (SQLITE_CORRUPT) → restaurée depuis le backup pré-phase8
  du jour ; fichiers corrompus archivés (`backups/corrupted-20261222/`).
- `.env` sandbox avait perdu `HPP_AUTH_SECRET` → restauré depuis git.
- Serveur dev : une chute en cours de session → redémarré, flux revalidé.

## 5. Dépendances direction (restantes)
- **Signature directrice PNG** (≥800 px, fond transparent) + **logos blanc et
  monochrome** : à uploader dans `/gestion/more/templates` (pipeline scellé prêt
  et vérifié). Le logo couleur est déjà intégré (`/hpp-logo.jpg`).
- Settings NIF/RCCM/CGV/paiements (B-7) : saisie direction en cours — les
  variables `{{company.nif}}` etc. les reflètent automatiquement dans les
  nouveaux documents (les PDFs émis restent immuables).
- **TOTP** : `HPP_TOTP_DEFERRED` reste actif en prod — retrait sur confirmation
  direction (récupération téléphone).

## 6. Déploiement prod (checklist, convention P0)
1. `tar` du source + `bun install` + `bun run test && bun run lint` (faits en dev).
2. Backup T0 : `custom.db` snapshot + copie `invoices/` + `uploads/`.
3. `sqlite3 db/custom.db < deploy-vps/phase8A-migration.sql` (validé).
4. Deploy artefact → `pm2 restart hpp-qr` → smoke : health, login, dashboard,
   **émission devis/facture de contrôle** (fallback attendu : 0 template actif),
   `/gestion/more/templates` visible.
5. Upload signature + logos via l'UI → activation template v1 direction.
6. Purge disque Option A : `sudo bash deploy-vps/disk-cleanup-optionA.sh` (dry-run
   puis `--apply`) — cible < 70 %.

## 7. Prochaines sous-phases (séquence direction)
8C (mass messaging + welcome back) → 8E → 8F → 8B → 8G → 8D → 8H.
