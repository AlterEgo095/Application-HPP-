# PHASE 8K — AUDIT MOBILE UX & DESIGN MARGINAL

> **Temps 1 — AUDIT (lecture seule)** · Date : 2026-12-30 · Prod audité : `https://hpph.net` (`commit: phase8J`, health 200)
> **Statut : AUDIT ONLY — 0 ligne de code modifiée, 0 commit, 0 déploiement.** ⚠️ STOP — attente validation direction avant Temps 2 (PHASE_8K_PLAN.md).
> Preuves brutes : `docs/8k-audit/probe-results.json` + 4 captures mobile 390×844 (`docs/8k-audit/*.png`) · script de sonde : `scripts/audit-8k-mobile-probe.js`.

---

## 0. Méthode, périmètre et limites de l'audit

| Élément | Réalisation |
|---|---|
| Audit code (lecture seule) | 25 fichiers clés lus (layout, manifest, SW, nav mobile, sheets, chat IA, middleware, globals.css, pages) + greps chiffrés (241 × `#0B5FFF`, 40 `<EmptyState>`, 80 skeletons, 0 `navigator.vibrate`, 0 import `react-markdown`/`framer-motion`) |
| Sondes prod live (read-only) | curl : `/` `/login` `/app` `/manifest.webmanifest` `/sw.js` (v3) `/offline` (**404**) `/gestion/dashboard` (307) `/api/gestion/clients` (401) `/api/health` ; sha256 HTML `qr.hpph.net` = `5f06f43c…0470f86c` (186 092 o) **identique** au scellé fix2 — QR intact |
| Mesures headless mobile | Chromium (Playwright) 390×844 DPR3, UA iPhone : TTFB / FCP / LCP / CLS / poids JS transféré / polices effectives / dark mode / **registrations SW = 0 sur toutes les pages testées** / 0 erreur console |
| Lighthouse 2026 | **Non ré-exécuté** (pas de binaire Lighthouse dans le sandbox) — référence : `docs/LIGHTHOUSE_REPORT.md` (Phase 7, 28 pages, Perf 48-99, A11y ≥ 96, BP ≥ 93). Re-mesure complète proposée en Phase 2. |
| Devices réels | **Non disponibles dans le sandbox agent** (iPhone SE/15, Pixel 7, A54) — remplacés par : audit code exhaustif + sondes headless + mesures web-vitals réelles. Les 8 vidéos 30 s/axe sont **à exécuter par la direction** sur devices (checklist fournie §9, complément de `docs/DEVICES_REAL_TEST.md`). |

**Non touché** : prod (lecture seule), repo (aucun commit), Prisma, API, `qr.hpph.net` (sha256 vérifié identique), VPS_PASS jamais manipulé.

---

## 1. Résumé exécutif

**Score global actuel : 3,4 / 5** — cible direction : **4,5 / 5**.

L'app est **fonctionnellement complète et techniquement saine** (RBAC béton, empty states/skeletons systématiques, offline queue réelle, performances web-vitals excellentes en live), mais elle **n'a pas encore le ressenti « app native » sur smartphone**, pour 4 raisons structurelles :

1. **Le Service Worker n'est enregistré nulle part sauf sur `/app`** (preuve live : `registrations: 0` sur `/`, `/login`, `/gestion`). Toute la couche PWA (install prompt Android, offline shell, push) est **théorique** pour un utilisateur qui n'a pas visité la page d'installation.
2. **La couche « native-feel » est incomplète** : pas de page `/offline` (404 en prod, qui casse en plus le precache du shell SW par effet `addAll`), pas de transitions de page, pas de retour haptique, splash iOS inexistant, flash blanc au lancement en dark mode.
3. **L'assistant IA n'a pas l'allure « ultra premium »** : réponses rendues en **texte brut** (`whitespace-pre-wrap`, aucun markdown malgré `react-markdown` présent dans package.json), attente blocante sans streaming (p95 ≈ 7 s, jusqu'à 15 s).
4. **La refonte 8J n'a pas atteint la couche mobile métier** : **241 occurrences du bleu 2024 `#0B5FFF` dans 60+ fichiers** (bottom nav, TabBar, page Plus, chat, listes portail/gestion, PDF) au lieu des tokens navy/red — le dark mode rattrape les surfaces (compat layer) mais pas la couleur d'accent : l'app mobile n'est visuellement pas encore « 8J ».

### Top 10 gaps critiques (P0)

| # | Gap | Preuve | Effort |
|---|---|---|---|
| P0-1 | SW jamais enregistré hors `/app` → pas d'installable Chrome, pas d'offline, pas de push | Sonde live : `sw.registrations = 0` sur `/`, `/login`, `/gestion` ; grep : 1 seul `serviceWorker.register` (dans `/app`) | 0,5 j (composant d'enregistrement global + smoke SW) |
| P0-2 | Page `/offline` inexistante (**404 live**) + le 404 fait **échouer `cache.addAll(SHELL)`** → le shell n'est précaché qu'en partie, en silence | curl `/offline` → 404 ; `sw.js` ligne 30 : `addAll(SHELL).catch(() => undefined)` | 0,5 j |
| P0-3 | Réponses IA rendues en texte brut — pas de markdown (titres, listes, tableaux GFM) | `assistant-chat.tsx` : `whitespace-pre-wrap` ; grep `react-markdown` : présent en dep, **0 import** | 0,5 j |
| P0-4 | Dérive de marque mobile : `#0B5FFF` × **241** dans **60+ fichiers** (nav, TabBar, More, chat, listes, PDF) au lieu des tokens navy 8J | grep chiffré §3 axe 5 | 1,5-2 j (migration mécanique + contraste) |
| P0-5 | Cartes « Administration » de `/gestion/more` affichées à **tous** les rôles (Équipe/Audit/Config/Modèles/Système/Rapports) — seuls l'aperçu Équipe et l'Assistant sont conditionnés | `more/page.tsx` : section Administration sans garde de rôle | 0,25 j |
| P0-6 | Flash blanc au lancement (manifest `background_color: #FFFFFF`) + aucun splash iOS (`apple-touch-startup-image` absent) — lancement en dark = écran blanc, ressenti « web » | manifest prod lu ; grep `apple-touch-startup` → 0 | 0,5 j |
| P0-7 | `repositionInputs={false}` sur toutes les BottomSheets vaul → risque champ masqué par le clavier iOS/Android (à confirmer device, fix 1 ligne si confirmé) | `bottom-sheet-vaul.tsx` ligne 24 | 0,25 j |
| P0-8 | Erreur de chargement `/portail/home` = texte nu « Erreur de chargement. » sans retry ni ErrorState | `portail/home/page.tsx` ligne 28 | 0,25 j |
| P0-9 | Zéro retour haptique : `navigator.vibrate` 0 usage (swipes, transitions expédition, envoi massif) | grep live | 0,25 j |
| P0-10 | Chat IA : pas de bouton « Copier » ni « Réessayer » sur les réponses | `assistant-chat.tsx` | 0,5 j |

### Top 10 améliorations marginales (P1)

| # | Amélioration | Impact ressenti | Effort |
|---|---|---|---|
| P1-1 | Streaming SSE des réponses IA (backlog B-7) | attente 3-15 s → premier mot en < 1 s | 1-2 j |
| P1-2 | Pull-to-refresh absent des 9 listes portail (présent sur 7 surfaces gestion) | cohérence du geste | 0,5 j |
| P1-3 | 4 modules orphelins inatteignables depuis la nav : Emails, Modèles de texte, Champs personnalisés, Listes de diffusion | découverte | 0,25 j |
| P1-4 | Pas de recherche globale côté portail client (palette ⌘K = staff only) | parité client | 1 j |
| P1-5 | Transitions de page inexistantes (fade/slide 150-200 ms, View Transitions API) | fluidité native | 0,5-1 j |
| P1-6 | Splash screens iOS générés (tailles Apple) + vérif adaptive icon Android | lancement premium | 0,5 j |
| P1-7 | Logout non synchronisé entre onglets (BroadcastChannel) + purge IndexedDB au logout (8K-11) | sécurité perçue | 0,5 j |
| P1-8 | Listes > 100 items non virtualisées (clients, audit, factures) | scroll 60 fps | 1 j |
| P1-9 | Dépendances mortes : `framer-motion` et `react-markdown` importés 0 fois (si P0-3 n'adopte pas ce dernier), `z-ai-web-dev-sdk` (backlog A-1) | hygiène/bundle | 0,25 j |
| P1-10 | Header : pas de shadow au scroll ; images services en webp (pas AVIF) ; LCP `/login` 2,08 s live (limite 2,5 s) | polish/perf | 0,5 j |

### Quick wins (≤ 2 h chacun, fort impact)

1. **Enregistrement global du SW** (composant 10 lignes monté dans root layout) — 30 min + smoke SW.
2. **Créer `/offline`** (page statique navy « Vous êtes hors ligne ») — 30 min ; répare aussi le precache shell.
3. **Markdown du chat IA** (adopt `react-markdown`, déjà installé) — 1 h.
4. **Masquer les cartes admin** de More selon le rôle — 20 min.
5. **`navigator.vibrate(10)`** sur trigger SwipeableRow + BottomNav tap — 20 min.
6. **`background_color` manifest** → `#0A1224` pour dark (ou splash générés) — 30 min.
7. **Boutons Copier/Réessayer** du chat — 45 min.
8. **ErrorState + retry** sur `/portail/home` — 20 min.

### Estimation effort global

| Batch | Contenu | Effort |
|---|---|---|
| Batch 1 — P0 | 10 correctifs ci-dessus + tests (441 Vitest, 36 Playwright, smoke 31) | **≈ 5 j-dev** |
| Batch 2 — P1 | 10 améliorations marginales + re-mesure Lighthouse 28 pages | **≈ 6 j-dev** |
| Batch 3 — dette mobile 8K | §7 (JWT TTL, IndexedDB, middleware→proxy, tests 40 échecs…) | **≈ 3 j-dev** |
| **Total** | | **≈ 14 j-dev** (Batch 1 seul suffit pour passer de 3,4 → ≈ 4,0) |

---

## 2. Score par axe

| Axe | Score actuel | Score cible | Priorité | Gap principal |
|---|---|---|---|---|
| 1. Expérience PWA native-like | **3,0 / 5** | ≥ 4/5 | P1 | SW non enregistré globalement, `/offline` 404 |
| 2. Gestion des fenêtres | **3,5 / 5** | ≥ 4,5/5 | P0 | clavier vs sheets, tests stacking absents |
| 3. Modules en place & découverte | **4,0 / 5** | ≥ 4,5/5 | P0 | 4 orphelins, cartes admin visibles à tous |
| 4. Réponse agent IA | **2,5 / 5** | ≥ 4,5/5 | P0 | pas de markdown, pas de streaming |
| 5. Design marginal & polish | **3,0 / 5** | ≥ 4,5/5 | P1 | 241 × `#0B5FFF` (bleu 2024) hors tokens 8J |
| 6. Performance perçue | **3,5 / 5** | ≥ 4/5 | P1 | bundle > cible RDC, pas de mesure 3G récente |
| 7. Consistance multi-rôles | **4,0 / 5** | ≥ 4,5/5 | P0 | RBAC visuel de More incomplet |
| 8. Erreurs & robustesse | **4,0 / 5** | ≥ 4,5/5 | P0 | `/offline` 404, erreur portail/home rudimentaire |
| **Global** | **3,4 / 5** | **4,5/5** | — | — |

---

## 3. Détail par axe

### Axe 1 — Expérience PWA native-like · **3,0 / 5**

**Points forts (à préserver)**
- Manifest complet et correct en prod : `display: standalone`, `orientation: portrait`, `id/start_url/scope`, `theme_color: #1B3A6B` (navy), **icône maskable 512** — vérifié live (curl JSON).
- `viewport-fit=cover` + `env(safe-area-inset-*)` réellement utilisés (bottom nav, header, sheets, barres d'action offset `bottom-[calc(env(safe-area-inset-bottom)+64px)]` depuis P7).
- SW v3 déployé et sain : 0 page privée en cache, purge totale au logout, vérifié 5/5 (`sw-prod-check.js`) au fix2 ; navigations HTML/RSC volontairement non interceptées (sécurité).
- Offline réel : file d'attente IndexedDB (`hpp-offline`), `OfflineBanner` sticky avec compteur « ⏳ N en attente de sync », replay au retour réseau, conflits loggés (`/api/offline/conflicts`).
- PullToRefresh maison (sans lib) sur 7 surfaces gestion (dashboard, clients, fiche client, pipeline, portefeuille, tâches, calendrier).
- Guide d'installation `/app` avec détection iOS/Android/desktop + enregistrement SW.
- `prefers-reduced-motion` respecté (globals.css ×2), tap feedback `active:scale-[0.97]` sur bottom nav et CTA.

**Gaps (avec preuves)**
1. **P0-1 — SW non enregistré hors `/app`** : grep `serviceWorker.register` → 1 seul hit (`(install)/app/page.tsx:19`). Sonde live : `registrations: 0` sur `/`, `/login`, `/gestion/dashboard`. Conséquences : Chrome n'offre le prompt d'installation que si un SW est enregistré → l'app **n'est pas installable** sans détour par `/app` ; pas d'offline, pas de push (`hpp-push-client` attend `serviceWorker.ready`). iOS : « Sur l'écran d'accueil » marche via le manifest, mais les notifications iOS 16.4+ exigent le SW.
2. **P0-2 — `/offline` 404 en prod** (curl). Le SW précache `SHELL = ['/', '/offline', …]` via `cache.addAll` qui **rejette entièrement si une seule URL échoue** — le `.catch(() => undefined)` masque l'échec → **aucune entrée du shell n'est précachée** en pratique. En mode avion : navigation = page d'erreur navigateur (le SW v3 ne répond pas aux navigations par design) ; seule la donnée portail en cache IndexedDB est rendue si l'utilisateur ne recharge pas.
3. Flash blanc au lancement : `background_color: #FFFFFF` (manifest) + aucun `apple-touch-startup-image` (grep 0) — lancement dark mode = écran blanc puis flash sombre.
4. Pas de transitions de route (aucun fade/slide) ; le swipe-back iOS n'existe pas en standalone (limitation plateforme — compensé par `AppHeader backHref` présent partout, OK).
5. Portail client : 0 PullToRefresh, 0 haptique.
6. Orientation : `portrait` locké côté Android installé seulement (iOS ignore) — cohérent mais à documenter.

**Recommandations (priorisées)** : P0-1 enregistrement global → P0-2 page `/offline` + précache individualisé (`Promise.allSettled`) → P0-6 splash/background → P1-2 PTR portail → P1-5 transitions → P1-6 splash iOS.

### Axe 2 — Gestion des fenêtres · **3,5 / 5**

**Points forts**
- BottomSheet maison à 2 niveaux : fallback CSS statique (zero-JS avant hydratation) puis vaul lazy (11 KB au premier ouvert) — drag handle visible, overlay blur, safe-area bottom, scroll interne borné (`maxHeight - 48px`), focus a11y (Title/Description sr-only).
- Dialogs métier Radix (quote-accept/refuse/issue/void/payment, merge, dedupe, import) : focus trap, ESC, retour du focus au trigger, stacking géré nativement par Radix.
- Deep links robustes : toutes les routes sont RSC/SSR → un lien direct `/gestion/clients/[id]` rend la fiche (preuve fix2 : 200/307 en smoke), refresh sur route profonde = pas de 404, session absente → 307 `/login?next=…&scope=…` (**re-vérifié live aujourd'hui** : `/gestion/dashboard` → 307).
- AppHeader `backHref` sur les pages de détail ; barres d'action offset au-dessus de la bottom nav (P7).
- Logout → purge SW complète (v3) + redirect `/login`.

**Gaps**
1. `repositionInputs={false}` (vaul) sur toutes les sheets → sur clavier haut (iPhone), les champs bas peuvent être masqués ; à confirmer sur device (d7 DEVICES_REAL_TEST), fix = 1 ligne.
2. Pas de pattern de **deep link avec modal** (`?modal=edit` inexistant) — les filtres de listes sont en state, pas dans l'URL → non partageables/préservés au reload (partiel : `/login?tab=` fait bien le job).
3. Tests Playwright : aucun scenario dédié stacking sheet→dialog, ni « back button ferme la modal » ; le comportement Radix est correct mais non verrouillé par tests.
4. Logout : SW purgé mais **IndexedDB hors-ligne conservée ~24 h** (8K-11) ; logout dans un onglet ne déconnecte pas les autres onglets (pas de BroadcastChannel).

**Recommandations** : test device clavier (P0-7) → garder `repositionInputs` défaut, ajouter padding bottom dynamique ; URL-sync des filtres (P2) ; BroadcastChannel logout (P1-7).

### Axe 3 — Modules en place & découverte · **4,0 / 5**

**Points forts**
- Bottom nav staff : 5 items (Tableau, Demandes **+ badge live**, Clients, Portefeuille, Plus) ; portail : 5 items (Accueil, Colis, Documents, Messages **+ badge non-lus polling 30 s**, Profil) — safe-area, indicateur actif, icônes lucide.
- `/gestion/more` : grille de **13 accès rapides** (Portefeuille, Tâches, Tags, Colis, Devis, Scan, Commandes, Factures, Paiements, Documents, Réclamations, Messages, Calendrier) + section Administration (6 cartes) + Sécurité + Assistant conditionnel (sonde RBAC) → tout module métier en ≤ 2 taps.
- Palette ⌘K solide : debounce 300 ms, AbortController, 7 catégories groupées, historique 5 requêtes (localStorage, 0 PII), placeholder explicite, accessibilité complète.
- **Fiche client 360° = hub de liens croisés** : 10 onglets TabBar (Timeline, Notes, Suivi, Demandes, Devis, Commandes, Expéditions, Documents, Paiements, Réclamations) — le parcours devis→commande→facture→paiement est cliquable (routes `to-order`, `invoice` présentes).
- EmptyState illustré navy/red + CTA : **40 usages / 32 fichiers** ; skeletons : **80 usages / 37 fichiers**. Aucune liste nue.
- Scan QR (`/gestion/scan`, caméra), calendrier, mass-message wizard 4 étapes, rapports, audit viewer — tous présents.

**Gaps**
1. **P0-5 — RBAC visuel incomplet sur More** : la section « Administration » (Équipe, Journal d'audit, Configuration, Modèles, Système, Rapports) est rendue pour tous les rôles staff ; un COMMERCIAL/OPERATIONS voit des cartes qui aboutiront à une erreur/vide. Seuls l'aperçu Équipe (`isAdmin`) et l'Assistant (`assistantOk`) sont conditionnés.
2. **P1-3 — 4 modules orphelins** : `/gestion/emails`, `/gestion/more/text-templates`, `/gestion/more/custom-fields`, `/gestion/more/recipient-lists` existent mais **aucun lien de nav ne pointe vers eux** (accessibles par URL seulement).
3. Portail client sans recherche globale (P1-4) ni accès direct « Mes factures/Paiements » depuis l'accueil (les KPI cards y mènent — OK, mais la nav ne liste que 5 zones).
4. TabBar fiche client : 10 onglets scrollables — bien mais dense sur petit écran ; grouper en 2 rangées ou sous-menus (option, P2).

**Recommandations** : masquer/montrer selon rôle (P0-5) → ajouter les 4 orphelins à More (P1-3) → palette portail (P1-4).

### Axe 4 — Réponse de l'agent IA · **2,5 / 5**

**Points forts**
- Sécurité exemplaire : RBAC strict `withGestion(['ADMIN','COMMERCIAL'])` (OPERATIONS → 403 → écran « Accès réservé » dédié), contexte whitelist numérique **0 PII**, audit `AI_CHAT_REQUEST` metadata only, rate limit 10/min/user, `max_tokens` 1500, timeout 15 s.
- Fallback rule-based transparent (HTTP 200, `fallbackUsed` + toast « mode dégradé ») ; kill switch `HPP_LLM_PROVIDER` documenté ; p50 ≈ 3 s / p95 ≈ 7 s mesurés en smoke 8I réel.
- UX de saisie soignée : 5 suggestions ≥ 44 px envoyées au clic, Enter pour envoyer / Shift+Entrée nouvelle ligne, maxLength 2000, **la question n'est jamais perdue** (restaurée dans l'input en cas d'erreur), historique session 20 tours localStorage, clear explicit, scroll auto smooth, aria-live polite.
- Devise USD verrouillée côté contexte (fix 8I, plus d'hallucination « € »).

**Gaps**
1. **P0-3 — Rendu texte brut** : `whitespace-pre-wrap` uniquement. Les réponses structurées du Nemotron (titres, **gras**, listes, **tableaux GFM du Top 5**) s'affichent comme du markdown non rendu. `react-markdown` **est déjà dans package.json** mais importé 0 fois — c'est un fix à faible risque, gros impact.
2. **Attente blocante** : `stream: false` + « L'assistant réfléchit… » pendant 3-15 s (p95) — aucune indication progressive (timer, étapes). Backlog B-7 (streaming SSE, 1-2 j) à remonter en P1 : l'infrastructure SSE existe déjà (`/api/gestion/messages/[threadId]/stream`).
3. Pas de boutons **Copier / Réessayer** par réponse ; pas de bouton « stop » (inutile sans streaming).
4. Multi-tours : 10 derniers tours renvoyés — OK ; mais pas de mémoire serveur (B-8, P4).
5. Non vérifié en direct (session requise) : qualité réelle des réponses aux 10 questions métier, compréhension « ce mois-ci » — l'e2e 27-assistant-8i couvre les 403 ; les tests unit 8I couvrent le format. À confirmer sur device (vidéo axe 4).

**Recommandations** : P0-3 markdown (+ styles GFM navy/red, tableaux scrollables) → P0-10 Copier/Réessayer → P1-1 streaming → ajouter au backlog : timer « réponse en X s ».

### Axe 5 — Design marginal & polish · **3,0 / 5**

**Points forts**
- Tokens 8J solides : navy `#1B3A6B`/red `#E63946`, dark `.dark` complet, compat layer intelligente (`.dark .bg-white → var(--card)`, etc.) qui rattrape les classes hard-codées ; Geist Sans/Mono chargés (**vérifié live** : `geistLoaded: true`, aucune dérive Times) ; `tracking -0.02em` + `text-wrap: balance` sur h1-h3 ; `--shadow-elevation-1/2/3` ; `--hpp-num` tabular ; focus rings navy ; `prefers-reduced-motion` ×2 ; EmptyState/Skeleton 8J ; captures live : light et dark conformes (cartes, halos navy, toggle).

**Gaps**
1. **P0-4 — Dérive de marque : `#0B5FFF` × 241 occurrences / 60+ fichiers** (grep chiffré) : bottom-nav, TabBar pilule, AppHeader, page More (30 occurrences), chat IA, listes clients/invoices/pipeline/shipments, register, PDF templates (`hpp-pdf.tsx` ×7), lib tags. C'est le bleu « 2024 », pas le navy 8J — le dark mode ne rattrape pas les classes arbitraires `text-[#0B5FFF]`. L'app mobile n'est donc **pas encore visuellement 8J** hors dashboard/login/empty states.
2. Dark mode : couvert par la compat layer sur les surfaces `bg-white/slate-*`, mais le bleu vif reste bleu vif en dark (non conforme `--primary #2E65A9` attendu).
3. Micro-détails : pas de ripple Android (scale 0.97 présent mais inégal — pas global sur tous les `<Button>`), pas de scroll-shadow sur le header sticky, toasts sonner sans durée différenciée (3 s/5 s) codée localement, dates relatives « il y a 2 h » absentes (`fmtDateTime` absolu).
4. Contraste : le P7 avait corrigé `#0B5FFF` → `#0846B8` pour le texte sur blanc (≥ 4,5:1) — les 241 occurrences incluent donc aussi des textes de contraste limite.
5. Non testé device : Virtual Keyboard insets, 120 Hz, etc. (vidéos axe 5).

**Recommandations** : migration mécanique `#0B5FFF` → `bg-navy-500` / `text-[#0846B8]` / dark `#2E65A9` (script codemod + revue visuelle, P0-4) → uniformiser le tap-feedback (utilitaire `tap-target`) → dates relatives → scroll shadow.

### Axe 6 — Performance perçue · **3,5 / 5**

**Mesures live (2026-12-30, Chromium mobile 390×844, réseau sandbox — pas de throttle 3G)**

| Page | TTFB | FCP | LCP | CLS | JS transféré | CSS |
|---|---|---|---|---|---|---|
| `/` | 305 ms | 424 ms | **592 ms** | **0** | 221 KB (16 chunks) | 27,5 KB |
| `/login?tab=client` | 1 524 ms* | 2 080 ms | 2 080 ms | 0 | 186 KB (13 chunks) | 27,5 KB |
| `/gestion/dashboard` (sans session → 307 → login) | 566 ms | 1 068 ms | 1 068 ms | 0 | 186 KB | 27,5 KB |

\* variance Cloudflare (TTFB neutre mesuré 0,30-0,82 s au curl). **0 erreur console partout** ; Geist chargé ; dark mode appliqué.

**Points forts**
- LCP/CLS excellents sur `/` ; bundles ≤ 250 KB tenus (228,8/243,2 KB au fix2) ; lazy systématique : recharts, vaul, palette, rich-text, Sentry (DSN-gated), offline IndexedDB ; polices next/font self-hosted ; polyfills 39,5 KB **conservés volontairement** pour les WebView RDC anciens (décision documentée).
- Référence Lighthouse P7 (28 pages) : A11y ≥ 96 (24/28 à 100), BP ≥ 93 ; Perf 48-99 selon charge.

**Gaps**
1. Budget RDC : 221 KB JS sur `/` > cible 200 KB (socle React 19+Next ~140 KB incompressible) ; `/login` LCP 2,08 s proche de la limite 2,5 s en 4G — en 3G RDC réel, dépassé.
2. Pas de virtualisation des listes > 100 items (clients, audit) ; recharts lazy mais rendu lourd sur mobile bas de gamme.
3. Images services en webp (pas AVIF) ; LCP `/login` peut gagner la priorisation du titre.
4. Lighthouse non ré-exécuté en 8K (limitation sandbox) — re-mesure 28 pages + throttle 3G à programmer en Phase 2 (JSON avant/après exigés par la direction).
5. 8K-2 (Perf `/` ≥ 90) toujours ouvert du backlog.

**Recommandations** : re-mesure complète en Batch 2 ; AVIF ; virtualisation ; preload LCP login.

### Axe 7 — Consistance multi-rôles · **4,0 / 5**

**Points forts**
- Défense en profondeur vérifiée **live aujourd'hui** : `/gestion/dashboard` 307 sans cookie, `/api/gestion/clients` 401, `/portail/home` 307 ; middleware + layouts serveur revalident en DB (tokenVersion/isActive) ; 150/150 routes gestion sous `withGestion` (fix2).
- Matrice RBAC testée (e2e 06-rbac-isolation-matrix + unit rbac/rbac-anysession, docs/RBAC_MATRIX.md).
- OPÉRATIONS : assistant masqué dans More + écran « Accès réservé » dans le chat ; CLIENT : jamais `/gestion/*`.
- Design system identique aux 4 rôles (mêmes composants, mêmes patterns loading/erreur), dark mode commun.

**Gaps**
1. More : cartes admin visibles à tous (P0-5, détail axe 3) — le seul écart d'expérience inter-rôles constaté.
2. Logout non synchronisé multi-onglets (P1-7) ; compte désactivé pendant une session → 307 à la prochaine navigation serveur (correct), mais une action en cours obtient un 401 brut (message api-messages, OK mais sans redirect auto vers login côté client à vérifier device).
3. Non testé en direct (sessions requises) : parcours complets par rôle — couverts par 36 Playwright (local). À confirmer sur devices (vidéos axes 7).

### Axe 8 — Erreurs, robustesse & états vides · **4,0 / 5**

**Points forts**
- `error.tsx` à 3 niveaux (root/gestion/portail) avec `ErrorState` 8J (retry + retour accueil) ; `not-found.tsx` custom ; Sentry dormant prêt (DSN-gated, scrub 0 PII).
- EmptyState ×40, Skeleton ×80 : aucune liste sans état ; palette : « Aucun résultat » + historique ; wizard mass-message avec preview/recipients-preview.
- Offline étendu : banner + queue + replay + compteur + conflits API ; rate limit 429 → message « Réessayez dans une minute » ; apiErrorMessage centralisé (`api-messages.ts`).
- Error boundaries testés (errors-audit.test.ts) ; 0 erreur console live.

**Gaps**
1. **`/offline` 404** (P0-2) : le cas « mode avion + navigation » n'a pas de page dédiée — c'est le seul trou de l'histoire offline.
2. `/portail/home` en échec API : texte nu « Erreur de chargement. » (P0-8) — pas d'ErrorState/retry, incohérent avec le reste.
3. Retry automatique réseau absent (le replay couvre les mutations en file, pas les GET échoués) ; pas d'indicateur « réseau lent » (skeletons tiennent ce rôle).
4. Sentry inactif en prod (DSN absent) — les erreurs JS réelles des devices ne remontent pas (à activer ou assumer, décision direction).

---

## 4. Top 10 P0 (bloquants UX)

| # | Quoi | Pourquoi | Impact | Effort | Preuve |
|---|---|---|---|---|---|
| P0-1 | Enregistrer le SW globalement (composant client dans root layout) | Sans lui : pas d'installable Chrome, pas d'offline, pas de push | L'app ne se comporte PAS en PWA pour tout nouvel utilisateur | 0,5 j | `sw.registrations=0` live sur 3 pages |
| P0-2 | Créer `/offline` + précache shell résilient (`allSettled`) | Mode avion = page erreur navigateur ; precache shell échoue en silence | Offline perçu cassé malgré une vraie architecture offline | 0,5 j | curl 404 + `sw.js` addAll |
| P0-3 | Rendre le markdown des réponses IA (react-markdown + styles GFM) | Réponses structurées illisibles (tableaux ASCII) | L'agent paraît « cheap », contraire à l'objectif ultra premium | 0,5 j | 0 import malgré dep présente |
| P0-4 | Migrer `#0B5FFF` → tokens 8J (241 occ. / 60 fichiers, codemod + revue) | L'app mobile n'est pas visuellement 8J ; contraste limite | Cohérence de marque, dark mode réel | 1,5-2 j | grep chiffré |
| P0-5 | Conditionner les 6 cartes admin de More au rôle ADMIN | Commercial/Operations voient des entrées qui échouent | Confiance + propreté RBAC perçue | 0,25 j | `more/page.tsx` |
| P0-6 | Splash iOS générés + `background_color` manifest cohérent dark | Flash blanc au lancement = signature « site web » | Première impression native | 0,5 j | manifest + grep 0 splash |
| P0-7 | Clavier vs BottomSheets (`repositionInputs`) — test device puis fix | Champs masqués par le clavier = frustration n°1 des sheets | Formulaires mobiles utilisables | 0,25 j | code + test d7 |
| P0-8 | ErrorState + retry sur `/portail/home` (et audit des pages client équivalentes) | Erreur = impasse | Robustesse perçue | 0,25 j | code ligne 28 |
| P0-9 | Haptique légère (`navigator.vibrate(10-15)`) sur swipes/transitions/envois | Zéro feedback physique — les apps natives vibrent | Ressenti natif Android | 0,25 j | 0 usage |
| P0-10 | Copier/Réessayer par réponse IA | Réponses longues non réutilisables, erreur sans issue | Chat premium | 0,5 j | code |

## 5. Top 10 P1 (marginal mais impactant)

| # | Quoi | Pourquoi | Impact | Effort |
|---|---|---|---|---|
| P1-1 | Streaming SSE de l'IA (B-7) | 3-15 s d'attente aveugle | Latence perçue divisée par ~3 | 1-2 j |
| P1-2 | Pull-to-refresh sur les 9 listes portail | Geste attendu par les clients | Cohérence native | 0,5 j |
| P1-3 | Relier les 4 modules orphelins dans More | Découverte | 0 fonction perdue | 0,25 j |
| P1-4 | Palette de recherche portail (self-scoped) | Parité client | Gain quotidien clients | 1 j |
| P1-5 | Transitions de page (fade 150 ms / View Transitions) | Dureté des navigations | Fluidité native | 0,5-1 j |
| P1-6 | Splash iOS + vérification adaptive icon device | Lancement premium | Première impression | 0,5 j |
| P1-7 | BroadcastChannel logout multi-onglets + purge IndexedDB (8K-11) | Données client résiduelles après logout | Sécurité perçue | 0,5 j |
| P1-8 | Virtualisation listes > 100 items | Scroll janky sur Android bas de gamme RDC | 60 fps | 1 j |
| P1-9 | Purge deps mortes (framer-motion, z-ai-web-dev-sdk ; react-markdown selon P0-3) | Hygiène + install plus légère | Maintenance | 0,25 j |
| P1-10 | AVIF images services + scroll-shadow header + dates relatives | Polish visible au quotidien | Perfection perçue | 0,5 j |

## 6. Quick wins (≤ 2 h, fort impact)

Voir §1 « Quick wins » : 8 actions, dont 4 débloquent des P0 entiers (P0-1, P0-2, P0-3, P0-5). **Séquence conseillée : 1→2→3 puis re-smoke 31 points.**

## 7. Dette technique mobile (8K)

Déjà tracée dans `docs/BACKLOG.md` — à intégrer au Batch 3 :

| # | Objet | Note audit |
|---|---|---|
| 8K-10 | JWT d'accès 2 h non révoqué à la déconnexion simple | Reste le gap sécurité mobile n°1 (appareils partagés) — recommandé : tokenVersion à chaque logout |
| 8K-11 | IndexedDB offline (~24 h) non purgée au logout | Double risque sur appareil partagé ; à coupler à P1-7 |
| 8K-12 | `middleware.ts` → `proxy.ts` (Next 16) | Fonctionne en prod ; à faire accompagné de la suite complète |
| 8K-1 | 40 tests Vitest rouges (assistant 8e, mailer, rich-text…) | Objectif 100 % vert avant tout nouveau batch |
| 8K-2 | Lighthouse Perf `/` ≥ 90 | Re-mesure 28 pages en Batch 2 |
| 8K-3 | Audit dark mode 58 pages | Compat layer couvre ; la migration P0-4 supprimera la majeure partie des exceptions |
| 8K-5 | Rotation secrets (VPS_PASS, NVIDIA_API_KEY, token GitHub) | Urgence direction, hors code |
| — | Sentry dormant (DSN absent) | Activer pour capter les erreurs réelles des devices RDC |
| — | Multi-onglets / BroadcastChannel | Nouveau (P1-7) |

## 8. Plan de correction suggéré

- **Batch 1 (P0, ≈ 5 j)** : quick wins 1-8 + P0-4 codemod tokens + P0-7 (après test device) ; tests après chaque sous-lot (441 Vitest cœur, 36 Playwright, TSC 0, Lint 0, bundle ≤ 250, smoke 31 points, vérif SW : registrations > 0 partout + shell précaché + 0 page privée en cache) ; commits intermédiaires `fix(8K): …` + tag.
- **Batch 2 (P1, ≈ 6 j)** : streaming IA → PTR portail → orphelins → palette portail → transitions → splash → BroadcastChannel → virtualisation → AVIF ; re-mesure Lighthouse 28 pages (JSON avant/après) + tests devices réels 8 vidéos.
- **Batch 3 (dette, ≈ 3 j)** : 8K-10, 8K-11(+P1-7), 8K-12, tests 100 % verts.
- **Effort total : ≈ 14 j-dev.** Un seul Batch 1 porte le score global de 3,4 → ≈ 4,0 ; Batch 1+2 → ≈ 4,5.

## 9. Critères de validation après correction

**PWA** : `registrations ≥ 1` sur `/`, `/login`, `/gestion`, `/portail` (sonde) · prompt d'install Android visible · mode avion : `/offline` servie du cache, aucune page blanche · push reçue ≤ 5 s (d3) · splash navy sans flash blanc (d-capture) · retour haptique perceptible sur swipe.
**IA** : markdown rendu (tableau Top 5 correct) · Copier/Réessayer présents · streaming actif (premier token < 1,5 s) · fallback KO/timeout/429 intact · 0 PII.
**Design** : `grep -r "#0B5FFF" src` → **0 occurrence** · captures mobile light/dark conformes tokens · Lighthouse A11y 100 maintenue.
**Modules** : 0 orphelin (checklist nav) · cartes More filtrées par rôle · palette portail opérationnelle.
**Fenêtres** : sheet + clavier → champ visible (d-device) · stacking sheet→dialog testé Playwright · deep link + refresh OK.
**Perf** : Lighthouse 28 pages JSON (Perf ≥ 90 cible sur `/` et `/login`, A11y ≥ 96, BP ≥ 93) · bundles ≤ 250 KB · CLS 0 maintenu.
**Non-régression** : 441/441 Vitest cœur · 36/36 Playwright · TSC 0 · Lint 0 · smoke 31/31 · RBAC 307/401/403 inchangés · SW v3/v4 : 0 page privée en cache, purge logout · QR scellé sha256 inchangé · `qr.hpph.net` sha256 `5f06f43c…` inchangé · bundle ≤ 250 KB.
**Vidéos direction** : 8 vidéos 30 s (1/axe) sur iPhone 15 + Pixel 7 minimum, stockées `docs/devices/` selon `DEVICES_REAL_TEST.md` (d1-d7 étendus de l'axe 1/2/5).

## 10. Rollback & risques

| Risque | Mitigation |
|---|---|
| SW v4 (enregistrement global) = changement de comportement réseau pour tous | Enregistrer le **v3 actuel inchangé** d'abord (aucune règle nouvelle), versionner v4 seulement si une règle change ; smoke SW 5 points avant/après ; rollback = retirer le composant d'enregistrement (1 commit revert) |
| Codemod `#0B5FFF` massive (60 fichiers) | Codemod mécanique + revue visuelle page par page + captures avant/après ; revert git par fichier ; contrastes vérifiés Lighthouse |
| Markdown IA : contenu LLM injecté comme HTML | react-markdown échappe par défaut (pas de dangerouslySetInnerHTML) + sanitize GFM ; test injection `<script>` |
| Streaming SSE | Derrière un flag env (`HPP_AI_STREAM=on`) ; fallback blocant conservé ; rollback = flag off |
| Splash iOS | Assets statiques seulement — zéro risque runtime |
| Clavier sheets | Fix derrière test device confirmé ; sinon ne rien changer (compat) |
| Virtualisation | Sur 2 listes d'abord (clients, audit) + tests curseur existants (8F) |
| Global | Aucun changement Prisma/API/middleware dans les Batchs 1-2 (sauf Batch 3 planifié) ; tarball scellé + backup T0 + rollback prêt selon `PHASE_8J_FIX2_DEPLOY_REPORT.md` §9 |

## 11. Verdict

**GO pour corrections : ✅ — sous réserve de la validation direction de ce rapport (Temps 2).**

Le socle est **sain et complet** ; les gaps identifiés sont concentrés, mécaniques et à faible risque technique. Trois chantiers portent l'essentiel du gain « ultra designer & natif » : **PWA réellement activée (P0-1/2), IA premium (P0-3 + P1-1), marque 8J sur mobile (P0-4)**.

**Reste à décider par la direction** :
1. Valider les scores et la priorisation P0/P1 (ou arbitrer : Batch 1 seul ?).
2. Arbitrage splash : `background_color` sombre unique vs splash iOS générés (P0-6).
3. Streaming IA : GO sur le flag env + 1-2 j (P1-1) dès le Batch 1 ?
4. Sentry : activer en prod (DSN) — capturer les erreurs réelles des devices ?
5. Nommer les devices réels disponibles (iPhone SE/15, Pixel 7, A54) et le responsable des 8 vidéos.
6. Budget Batch 3 (dette 8K) : dans la même phase 8K ou séparée ?

---
*Audit réalisé en lecture seule — aucune modification de code, aucun commit, aucun déploiement. Preuves : `docs/8k-audit/` (JSON + 4 captures), script `scripts/audit-8k-mobile-probe.js`, greps chiffrés cités par section. QR scellé et `qr.hpph.net` vérifiés intacts.*
