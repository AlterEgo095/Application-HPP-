# PHASE 8J-1 — AUDIT FRONTEND "ULTRA DESIGNER"

Date : 2026-12-29 · Périmètre : `src/` (405 fichiers, 59 pages, 182 routes) · Baseline tests : **441/441 Vitest** (30 fichiers) · Playwright : 11 specs (65 checks) — exécutés en 8J-8 : 36/36 verts.

## Score actuel : 2,9 / 5

| Dimension | Score | Constat |
| --- | --- | --- |
| Identité brand | 1,5 | Logo HPP jamais utilisé dans l'app ; seul un bloc bleu « HPP » texte. `public/logo.svg` est un asset générique (fond sombre), pas le logo fourni. |
| Palette | 2,0 | 421 occurrences de `#0B5FFF` (bleu SaaS générique) dans 105 fichiers. Navy/red du logo quasi absents (`hpp-navy` : 1 fichier). |
| Typographie | 3,0 | Geist Sans/Mono déjà chargés, mais aucune échelle ni tracking codifiés ; titres à 4 tailles arbitraires. |
| Espacement | 2,5 | Grille 4 px non respectée (padding 13/15/22 px) ; `max-w-lg` partout, y compris sur desktop. |
| Élévation | 3,0 | Ombres lourdes + `rounded-2xl` systématique (214 usages) ; peu de borders fines. |
| Composants | 3,0 | Base shadcn saine mais réglages par défaut : boutons 36 px, inputs 36 px, cards radius 12 sans hiérarchie. |
| Empty / loading | 3,0 | `EmptyState` et `SkeletonList` existent mais minimalistes ; aucun empty state illustré brand. |
| Dark mode | 1,0 | Tokens `.dark` partiels, aucun `ThemeProvider`, 293 `bg-white` et 1 272 classes `slate-*` hard-codées. |
| Desktop | 1,5 | Shell mobile-first : bottom nav + `max-w-lg` ; aucune sidebar, aucun tableau, dashboard en 2 colonnes. |
| Motion | 3,0 | Animations CSS légères et `prefers-reduced-motion` respecté, mais durées/easing non unifiés. |
| Error boundaries | 0,5 | Aucun `error.tsx`, aucun `not-found.tsx` custom. |
| Accessibilité | 4,0 | `aria-*`, labels, `data-testid` de bout en bout ; contraste à vérifier après passage au red. |

## Gaps majeurs

1. **Zéro logo** dans l'interface (header, login, landing, favicon, emails) — l'app ne ressemble pas à HPP.
2. **Palette hors-brand** : `#0B5FFF` (421×) au lieu du navy `#1B3A6B` et du red `#E63946` du logo.
3. **Dark mode inexistant** en pratique : pas de provider, pas de toggle, surfaces claires hard-codées.
4. **Desktop sous-exploité** : `max-w-lg`, bottom nav, 0 sidebar, 0 tableaux, dashboard mobile sur écran 27".
5. **Hiérarchie visuelle faible** : titres, KPI et actions au même poids ; pas de échelle typographique.
6. **Aucune garde-fou d'erreur** : un crash API = page blanche.
7. **Empty states génériques** : texte seul, sans illustration ni CTA contextuel.
8. **Composants par défaut** : boutons/inputs 36 px, focus ring bleu générique, ombres lourdes.
9. **Landing/login génériques** : dégradé bleu, badge texte, aucune preuve de confiance (stats, logos, avis).
10. **Motion non systématisé** : durées dispersées, pas de tokens de transition.

## Top 10 quick wins (80 % de l'impact)

1. **Tokens navy/red/gray** dans `globals.css` + `design-tokens.ts` → re-skin immédiat de 100 % des écrans.
2. **Logo partout** : mark 32 px header, full logo login/landing, favicon + PWA dérivés.
3. **Boutons** 32/40/48 px, navy `#1B3A6B`, hover `#16305A`, focus ring navy 2 px.
4. **Inputs** 40 px, border gray-300, focus navy + ring 3 px, erreur red-600.
5. **Cards** white + 1 px border gray-200 + radius 12 + shadow `0 1px 3px rgba(0,0,0,.04)`.
6. **KPI cards** : icône navy, valeur 28 px, delta, sparkline, hover border.
7. **Landing** : hero logo + tagline + stats (500+ colis, 15 pays) + 3 services + preuve.
8. **Login** : split desktop (brand à gauche, form à droite), logo 64 px, trust shield.
9. **Dark mode** : `next-themes` + script anti-FOUC + compat layer pour les 293 `bg-white`.
10. **Desktop** : sidebar ≥ 1024 px, contenu `max-w-6xl`, KPI 5 colonnes, tableaux sticky.

## Plan d'exécution (6 jours)

| Jour | Phase | Livrables | Estimation |
| --- | --- | --- | --- |
| 1 | 8J-1 Audit + 8J-2 Direction | Ce rapport + `PHASE_8J_DESIGN_DIRECTION.md` | 2-3 h |
| 2 | 8J-3 Quick wins | Tokens, logo, typo, spacing, ombres, boutons, inputs, cards | 1 j |
| 3 | 8J-4 Pages wow | Landing, login, dashboard, portail | 1 j |
| 4 | 8J-5 Dark + 8J-6 Desktop | Provider, toggle, sidebar, tables | 1-2 j |
| 5 | 8J-7 Motion + erreurs + empty states | Error boundaries, 404/500, empty states | 1 j |
| 6 | 8J-8 QA | Lighthouse, Vitest, Playwright, devices, bundle | 1 j |

## Non-négociables préservés

- 0 changement comportemental : seules des classes visuelles, des assets et des composants de présentation sont modifiés.
- `data-testid` / `data-hpp-*` intacts ; API et schéma Prisma inchangés.
- Tests Vitest verts à chaque commit ; Playwright exécuté sur la baseline finale.
- Rollback : chaque phase est un commit isolé, `git revert` possible par phase.
