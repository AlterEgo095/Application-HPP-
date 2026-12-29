# PHASE 8J — NOTES DE LIVRAISON

Date : 2026-12-29 · Branche : `main` · Baseline : phase 8I en production.

## Résumé

Refonte frontend « Ultra Designer » exécutée sans changement comportemental : nouvelle identité navy/red extraite du logo, tokens complets, dark mode, shell desktop, pages d'entrée (landing, login, dashboard, portail) et garde-fous d'erreur. Les 441 tests Vitest et les 36 tests Playwright (65 checks) restent verts.

## Livrables par phase

### 8J-1 — Audit
- `docs/PHASE_8J_AUDIT.md` : score 2,9/5, 10 gaps, top 10 quick wins, plan 6 jours.

### 8J-2 — Direction
- `docs/PHASE_8J_DESIGN_DIRECTION.md` : mood « Stripe meets Maersk », palette échantillonnée du logo, typo, densité, motion.
- `docs/DESIGN_SYSTEM.md` : règles d'usage navy/red, contraste, élévation, composants, dark mode, a11y.
- `src/lib/design-tokens.ts` : spectres navy 50→900, red 50→900, neutrals, sémantiques, dark, typo, spacing, radius, élévation, motion.

### 8J-3 — Quick wins
- `src/app/globals.css` : tokens CSS complets, élévation 1/2/3, dégradés brand, motion, compat dark.
- Logo : `public/hpp-mark.png`, `favicon-64.png`, `hpp-mark-192/512.png` dérivés du logo officiel ; `HPPLogo` / `HPPLogoLockup`.
- Composants : boutons 32/40/48 px navy, inputs 40 px focus navy, cards border + shadow subtile, table sticky, badges, skeletons, empty states illustrés.
- Migration palette : 421 occurrences `#0B5FFF` → navy `#1B3A6B`, classes arbitraires → tokens.

### 8J-4 — Pages wow
- Landing : hero logo + tagline + stats + CTA, sections services/pourquoi/destinations/parcours, footer.
- Login : split desktop (brand gauche / form droite), logo, onglets, TOTP préservé, trust.
- Dashboard : greeting + date, 9 KPI cards (icône navy, delta, montants fr-FR), graphique 30 j, tâches.
- Portail home : carte de bienvenue navy, KPI, expéditions récentes.

### 8J-5 — Dark mode
- `next-themes` + `Providers`, toggle header/sidebar, script anti-FOUC, tokens sombres.
- Compat layer pour `bg-white`, `slate-*`, sémantiques ; charts adaptés ; `hpp-white` / `hpp-on-white` pour les surfaces blanches impératives.
- Vérifié : login, landing, dashboard en clair/sombre (captures).

### 8J-6 — Desktop
- Sidebar 248 px ≥ 1024 px (logo, nav, badge, toggle thème), contenu `max-w-6xl`.
- Pipeline : 4 colonnes visibles ; listes clients/expéditions plein largeur ; devis/paiements/commandes élargis à `max-w-4xl`.
- Mobile inchangé : bottom nav, cartes 2 colonnes.

### 8J-7 — Erreurs & empty states
- `app/error.tsx`, `gestion/error.tsx`, `portail/error.tsx`, `not-found.tsx` (404 brand).
- Empty states illustrés + CTA ; skeletons text/card/row/table.

## QA

| Contrôle | Résultat |
| --- | --- |
| Vitest | **441/441** (30 fichiers) |
| Playwright | **36/36** (65 checks) — run complet vert |
| Build production | **OK** (54 pages statiques, routes dynamiques) |
| Bundle gzip | `/` 238,7 KB · `/login` 243,7 KB (budget 250 KB) |
| Lighthouse `/` | Perf **73** · A11y **100** · BP **100** · SEO **100** |
| Dark mode | Vérifié login/landing/dashboard |
| Desktop | Vérifié dashboard/clients/pipeline |
| data-testid / API / schéma | Intacts |

## Écarts assumés

- **Lighthouse Perf 73** en sandbox (serveur local, émulation mobile) : objectif 90 non atteint dans cet environnement ; les images de services et le socle React 19 pèsent sur le LCP. Optimisation à poursuivre en préprod (formats AVIF, priorisation LCP, réduction CSS).
- **Tables desktop** : les listes restent des cartes (mobile-first) ; le pipeline est en 4 colonnes et les pages clés sont élargies, mais les tableaux denses clients/devis/factures ne sont pas généralisés à toutes les pages.
- **58 pages** : la compat dark couvre les utilitaires legacy, un audit page par page reste recommandé avant la généralisation.

## Rollback

Chaque phase est isolée dans un commit ; `git revert <sha>` suffit à revenir au state 8I. Les assets DB, factures et `.auth` ne sont pas versionnés dans ces commits.
