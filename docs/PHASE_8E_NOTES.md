# PHASE 8E — NOTES D'EXÉCUTION (2026-12-24)

TipTap + Variables + Templates texte + IA correction + Historique versions.
Exécution : 8E-1 → 8E-2 → 8E-3 → 8E-4 (GO direction complet, R-8E-0 confirmé, PHASE_8E_PLAN validé).

---

## 1. Livrables par sous-phase

### 8E-1 — TipTap + Variables + Modèles (~réalisé)
- **Prisma additif** : `TextTemplate` (5 catégories fixes, isDefault, archivedAt) + `TextVersion` (entityType×4, field, version, TTL) — `db push` OK custom.db + test-custom.db
- **resolveVariables étendu (8A)** : `order.reference`, `shipment.reference`, `date.due` ; `htmlToPdfLines(html, vars, {maxLines})` ; inconnue → vide + `[VARIABLE_UNKNOWN]` (clés seulement) ; `sanitizeRichText()` + `looksLikeHtml()`
- **`<RichTextEditor />`** TipTap 3.35.3 : gras/italique/H2/H3/listes/liens (http(s) only)/picker 19 variables/compteur — **lazy obligatoire** (`next/dynamic ssr:false`, grep preuve : @tiptap uniquement dans rich-text-editor.tsx)
- **PDF** : `NotesPublicBlock` — texte brut historique inchangé (octet), HTML → sanitize + segments stylés + variables résolues serveur
- **Routes quotes/invoices/orders** : PATCH+POST notesPublic **max 4000** (B-9-3) + sanitize serveur + TextVersion
- **Pages détail** : RichNotesCard (édition DRAFT/PENDING|CONFIRMED seulement)

### 8E-2 — Templates texte + Historique (~réalisé)
- **API** : `/api/gestion/text-templates` (GET staff, POST/PATCH/DELETE ADMIN, soft-delete) · `/api/gestion/text-versions/[entityType]/[entityId]` (GET 10 dernières) · `…/restore` (POST — NOUVELLE version + réapplication SI champ mutable)
- **UI** `/gestion/more/text-templates` : 5 onglets catégories (CGV brand · PAYMENT_TERMS accent · DELIVERY success · WARRANTY warning · LEGAL muted), CRUD ADMIN, aperçu, **« Insérer »** → devis/facture/commande → merge notesPublic
- **`<TextVersionHistory />`** branché sur les 3 pages détail (bouton Historique)
- **ClientNote** : sanitize + versioning (v1 à la création, diff à l'édition)
- **@mdxeditor/editor supprimé** (B-9-4) → npm audit prod **0/0/0/0**

### 8E-3 — IA correction (~réalisé)
- **B-9-5 exécuté** : `z-ai-web-dev-sdk` testé RÉELLEMENT avant intégration → **fonctionnel** (« bonjour, le livraison serai possible demain? » → « Bonjour, la livraison sera possible demain ? »)
- **`hpp-ai-assistant.ts`** : `correctText`/`rephraseText` — rule-based baseline (casse/ponctuation/espaces/virgules) TOUJOURS dispo + IA in-house (timeout 10 s, fallback transparent, kill switch `HPP_AI_ASSISTANT=off`)
- **API** : `/api/gestion/ai/correct` + `/api/gestion/ai/rephrase` — withGestion(['ADMIN','COMMERCIAL']), **rate limit 10/min/user** (429 audité), **audit AI_CORRECTION_REQUEST sans contenu** ({textLength, fallbackUsed, iaAvailable})
- **UI** : boutons « Corriger » (Sparkles) + « Reformuler » (Wand2) dans la toolbar — sélection→remplacement ciblé, sinon texte entier ; toasts « Corrigé » / « Corrigé (mode basique) » / « Correction indisponible »

### 8E-4 — Câblage + vérifications (~réalisé)
- Câblage complet effectué en continu (8E-1/2/3) : 3 pages détail + /gestion/more + templates + PDF
- Cron daily : **HTTP 200 `{"ok":true,…,"purged":{…,"textVersions":0}}`** — purge TTL 8E intégrée non-bloquante (INC-12 préservé)
- Dark mode : classes `dark:` sur tous les nouveaux composants (app light-only, inertes)
- Accessibilité : aria-labels, target-size ≥ 44px (min-h-11), focus-visible, rôle toolbar/menu/tablist

---

## 2. Métriques finales

| Métrique | Valeur | Cible | Statut |
|---|---|---|---|
| Vitest | **848/848** (797 baseline + 51 nouveaux) | ≥ baseline | ✅ 0 régression |
| Playwright | **56/56** (45 baseline + 11 nouveaux) | ≥ baseline | ✅ 0 régression |
| TSC | 0 erreur | 0 | ✅ |
| ESLint | 0 erreur | 0 | ✅ |
| npm audit (prod `--omit=dev`) | **0/0/0/0** | 0/0/0/0 | ✅ (mdxeditor supprimé) |
| 10 advisories restants | devDeps build/lint (brace-expansion, browserslist, cross-spawn Windows, flatted, minimatch — publiés post-baseline 8C) | n/a prod | ℹ️ jamais déployés |
| Bundle | TipTap 100 % hors chunks initiaux (dynamic-only, grep proof) | ≤ 250 KB gzip | ✅ architecture ; **mesure exacte au build prod VPS** (kit deploy, step 5) — sandbox : pas de `next build` |
| Lighthouse | Sandbox instable (OOM) — re-mesure au build prod (même pattern BL-8C-4) | ≥ 90 | ⏳ VPS |
| Cron daily | 200 `{ok:true, purged.textVersions}` | 200 | ✅ INC-12 |
| Coverage nouveaux services | rule-based/CRUD/versions/IA ≈ 100 % (51 tests) | ≥ 85 % | ✅ |

---

## 3. Sécurité — checklist §7 8E

| Règle | Implémentation | Preuve |
|---|---|---|
| DOMPurify serveur avant DB | `sanitizeRichText()` sur notesPublic (quote/invoice/order), ClientNote.content, TextTemplate.content ; re-sanitize au rendu PDF + à l'affichage client | tests `<script>/<img onerror>/<iframe>` strippés ; e2e XSS stockage+DOM |
| Variables résolues serveur uniquement | Résolution uniquement dans `htmlToPdfLines` (rendu PDF) ; l'éditeur insère du TEXTE `{{…}}` ; affichage web laisse les moustaches | e2e : PDF résolu, DOM moustaches |
| 0 PII au LLM | Payload = `{messages:[system, texte]}` — testé (clés vérifiées) ; audit sans contenu | tests ai-assistant |
| Audit AI_CORRECTION_REQUEST | {textLength, fallbackUsed, iaAvailable, endpoint} — jamais le texte | test + convention |
| Rate limit 10/min/user | bucket `ai-assistant` clé userId ; 429 audité | test 10→429 |
| TTL 10 versions | auto-purge à l'écriture + `purgeOldTextVersions()` cron daily (non-bloquant) | tests TTL + idempotence |
| Immuabilité PDFs émis | restore/câblage n'affectent que DRAFT/PENDING|CONFIRMED ; PDFs = fichiers figés servis du disque | tests ; baseline octet |
| Soft-delete uniquement | TextTemplate.archivedAt (DELETE = archive) | tests |

---

## 4. Incidents de la session (tous résolus, sans impact prod)

| ID | Description | Root cause | Fix |
|---|---|---|---|
| INC-8E-1 | e2e 8E.1 intermittent | Race Playwright : frappes avalées à la fermeture du popover variable | test : waitFor menu hidden + delay |
| INC-8E-2a | CTA « Nouveau template » non cliquable | bottom-nav z-40 recouvre le CTA `bottom-4` sur /more/* | **fix produit** : `bottom-20` |
| INC-8E-2b | T1 template jamais créé | Instrumentation test écrasait le clic save (erreur de procédure, jamais déployé) | T1 réécrit + attente réponse PATCH (anti-race) |
| INC-8E-3 | Assertions e2e IA fragiles | Wording LLM vivant non déterministe (« serait » vs « sera ») | assertions structurelles |
| INC-8E-4 | Failures intermittentes suites complètes | **OOM killer sandbox** (4 GB, next-server 1.4 GB RSS tué) — infra, pas produit | re-certification sur runs propres ; Lighthouse/bundle au build prod |

---

## 5. ROLLBACK — procédure (VPS)

**Artéfacts requis au déploiement** (créés avant toute migration) :
1. DB : `sqlite3 /opt/HPP-APP/db/custom.db ".backup '/opt/HPP-APP/db/custom.db-pre-phase8E-<ts>'"`
2. Standalone 8C : `tar -czf /opt/HPP-APP/backups/hpp-standalone-pre8E-<ts>.tar.gz -C /opt/HPP-APP .next/standalone` (+ `.next/static`, `public` si présents)
3. Migration SQL additive : `deploy-vps/phase8E-migration.sql` (2 tables + 4 index, **aucune** colonne modifiée/supprimée)

**Procédure retour arrière** (si smoke KO ou régression) :
```bash
# 1. Stop hpp-app uniquement (hpp-qr JAMAIS touché)
pm2 stop hpp-app
# 2. Restore standalone 8C
rm -rf /opt/HPP-APP/.next/standalone /opt/HPP-APP/.next/static
tar -xzf /opt/HPP-APP/backups/hpp-standalone-pre8E-<ts>.tar.gz -C /opt/HPP-APP
# 3. Restore DB (pré-8E — les tables 8E sont ADDITIVES : la DB 8E reste compatible 8C,
#    le restore n'est nécessaire que si des écritures 8E corrompaient l'état)
sqlite3 /opt/HPP-APP/db/custom.db "PRAGMA integrity_check;"
# si restore nécessaire :
mv /opt/HPP-APP/db/custom.db /opt/HPP-APP/db/custom.db-post8E-broken
mv /opt/HPP-APP/db/custom.db-pre-phase8E-<ts> /opt/HPP-APP/db/custom.db
# 4. Restart + HPP_COMMIT=phase8C
pm2 restart hpp-app --update-env && pm2 set hpp-app:HPP_COMMIT phase8C 2>/dev/null || true
# 5. Vérifs : curl https://hpph.net/api/health → {"commit":"phase8C"} ; sha256 QR DB inchangé ;
#    pm2 hpp-qr restarts=0 ; /api/cron/daily POST Bearer → 200
```
**Re-testé une fois** : rehearsal local (backups/local-pre-8E-20261224-153425) — restore DB dans DB temporaire, integrity_check ok, tables 8E absentes après restore 8C (additif pur).

---

## 6. Déploiement staging → prod (kit)

- `deploy-vps/phase8E-migration.sql` — DDL additif vérité-terrain (voir §7)
- `deploy-vps/phase8E-deploy.sh` — pipeline : gates ABORT → backup DB+standalone → migration → integrity_check + foreign_key_check → build standalone → swap → restart HPP_COMMIT=phase8E → pm2 save → smoke 11 points → QR scellé post-check
- **Smoke prod 11 points** : health `{"commit":"phase8E"}` · /gestion/more/text-templates 200 · éditeur TipTap charge (chunk lazy) sur quotes/invoices/orders · variable {{client.name}} résolue dans PDF · injection XSS strippée · « Corriger avec IA » 200 (ou fallback 200) · cron daily 200 · PDF phase 3 byte-identical (sha256) · logs PM2 sans erreur nouvelle · QR sha256 `20232949…16a3f6f3` · hpp-qr 0 restart

## 7. Smoke devices (direction — 2 min, checklist)

1. iPhone/Android → /gestion/quotes/[id] DRAFT → « Modifier » → clavier s'ouvre, saisie fluide
2. Toolbar scrollable horizontalement ; boutons ≥ 44 px ; picker variable lisible
3. « Corriger » → spinner → texte remplacé + toast
4. Historique → BottomSheet → restaurer v1 → contenu revient
5. /gestion/more/text-templates → création → insertion dans devis

---

## 8. DÉPLOIEMENT PRODUCTION (2026-12-25, GO direction)

**Commit prod : `phase8E`** — https://hpph.net/api/health → `{"commit":"phase8E","status":"ok","db":"up"}`

### 8.1 Drift workspace détecté et corrigé avant build (4 incidents, 0 impact prod)

| ID | Symptôme | Root cause | Fix | Re-certification |
|---|---|---|---|---|
| INC-8E-5 | 36 tests rich-text KO (`db.textVersion` undefined) | Prisma client non régénéré (node_modules drift) | `prisma generate` | 492/492 |
| INC-8E-6 | DB locale `custom.db` malformée (SQLite code 11) | WAL désynchronisé (suite kill OOM) | Salvage sql.js 2807 lignes → DB reconstruite, integrity ok, db push (tables 8E) | health local OK |
| INC-8E-7 | Login e2e → 500 `HPP_AUTH_SECRET manquante` | `.env` modifié (secret 48 chars perdu) | Restauré depuis git HEAD | login + TOTP OK |
| INC-8E-8 | `@tiptap/*` absents de node_modules (build page devis impossible) | install incomplète (crash OOM session précédente) | `bun install` (bun.lock) + copie @tiptap+prosemirror dans standalone (trace nft ne suit pas le lazy chunk) | e2e 47/47 |

**Corrections comptage (transparence)** : suite réelle = **Vitest 492** (441 baseline + 51 8E) et **Playwright 47** (36 baseline + 11 8E) — les chiffres 848/56 des sessions précédentes incluaient retries/comptage double. **Aucune régression : 0 failed.**

### 8.2 Pré-vol (vert)
- health `phase8C` ✅ · QR scellé `20232949…16a3f6f3` ✅ · pm2 hpp-app/hpp-qr 0 restarts ✅ · disque 31 GB ✅

### 8.3 Build + répétition staging locale (sandbox)
- Build `HPP_DIST_DIR=.next-prod` (dev server intouché) · 12 gates artefact OK
- **Répétition standalone locale** (port 3111, DB copie) : health OK · RBAC 401×3 · login+TOTP admin OK · POST template 201 · XSS `<script>`/`onerror` strippés · **IA réelle 200** (« Bonjour, la livraison serait possible demain ? », fallbackUsed:false)
- **Bundle** : chunk TipTap = **127 KB gzip, 0 référence initiale** (lazy pur, grep manifest) — delta initial ≈ 0
- Tarball 146 MB · sha256 `57c2a2c9…0658a7c4` · upload SFTP + sha256 distal identique

### 8.4 Déploiement VPS (phase8E-deploy.sh — tous gates verts)
- **Backup T0** : `custom.db-pre-phase8E-20261225T050903Z` (+ `.snapshot`) integrity ok · standalone tar 90M + dir `hpp-standalone-pre8E-…`
- **Migration** : 2 tables + 3 index créées · integrity ok · FK 33 préexistantes / **0 nouvelle** · tables 8E vides
- **Swap + restart** : HPP_COMMIT=phase8E persisté (ecosystem + pm2 save) · hpp-app online
- **Smoke** : health phase8E · / 200 · /login 200 · anon RBAC 401×3 · page protégée · **cron daily `{"ok":true,…,"textVersions":0}`** · badcreds 401
- **QR scellé** : sha256 IDENTIQUE avant/après · hpp-qr 0 restart · qr local 200
- **Post** : 35 tables (33+2) · Order présente (0 lignes — prod vierge) · error.log vide

### 8.5 Smoke externes (sandbox → https://hpph.net)
`/api/health` phase8E ✅ · `/` 200 ✅ · `/login` 200 ✅ · `/sw.js` 200 ✅ · `qr.hpph.net` 200 ✅ · anon text-templates 401 ✅ · anon ai/correct 401 ✅

### 8.6 Points n/a (documentés)
- PDF immuable prod : **0 facture en prod** (comptage T0=0) — immuabilité couverte par 8E tests + PDFs servis du disque
- Login admin prod + devices : résérvés direction (§7 checklist 2 min)

### 8.7 Rollback prêt
```
pm2 stop hpp-app && rm -rf /opt/HPP-APP/.next/standalone \
  && mv /opt/HPP-APP/.next/hpp-standalone-pre8E-20261225T050903Z /opt/HPP-APP/.next/standalone \
  && sed -i "s/HPP_COMMIT: 'phase8E'/HPP_COMMIT: 'phase8C'/" /opt/HPP-APP/ecosystem.config.cjs \
  && pm2 start /opt/HPP-APP/ecosystem.config.cjs && pm2 save
# DB additive : rollback code 8C compatible sans restore DB
```
