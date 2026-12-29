# HPP DESIGN SYSTEM — Phase 8J

Référence opérationnelle pour tous les écrans. La source de vérité des valeurs est `src/lib/design-tokens.ts` ; les variables CSS sont dans `src/app/globals.css`.

## 1. Couleurs

| Token | Usage | Interdit |
| --- | --- | --- |
| `navy-500` `#1B3A6B` | CTA primaire, liens, navigation active, icônes | — |
| `navy-600` `#16305A` | Hover CTA | — |
| `navy-700` `#122648` | Active/pressed | — |
| `navy-50/100` | fonds de section, badges d'information | texte |
| `red-500` `#E63946` | badge critique, alerte, indicateur actif (1-2 max/écran) | gros blocs, corps de texte sur blanc |
| `red-600` `#C92E3A` | texte d'erreur, icône danger | fond plein |
| `danger` `#DC2626` | bouton destructif, états invalides | remplacer le brand red |
| `success` / `warning` / `info` | états sémantiques | usage décoratif |

**Contraste** : corps de texte ≥ 4,5:1, grands textes/UI ≥ 3:1. `red-500` sur blanc = 4,17:1 → réservé aux grands textes et aux pictogrammes. Pour un texte d'erreur, toujours `red-600` ou `danger`.

## 2. Typographie

- Geist Sans (400/500/600/700) + Geist Mono pour références et montants.
- Échelle : Display 48/56/64 · H1 36 · H2 28 · H3 22 · H4 18 · Body 16/15 · Small 14 · Caption 12.
- Tracking `-0.02em` sur Display/H1/H2 ; `tnum` sur tous les tableaux et montants.
- Un seul H1 par page. Un H2 introduit chaque section.

## 3. Espacement

Grille 4 px. Valeurs autorisées : 4, 8, 12, 16, 24, 32, 48, 64.
- Pages : 16 mobile / 24 tablet / 32 desktop.
- Cards : padding 16 (sm) / 20 (md) / 24 (lg).
- Boutons : hauteur 32 (sm) / 40 (md) / 48 (lg).
- Gap sections : 24 / 32 / 48.

## 4. Élévation

| Niveau | Style | Usage |
| --- | --- | --- |
| 0 | flat | lignes, cellules |
| 1 | `1px border gray-200` + `0 1px 3px rgba(0,0,0,.04)` | cards statiques |
| 2 | `1px border` + `0 4px 12px rgba(0,0,0,.08)` | popovers, menus |
| 3 | `0 20px 40px rgba(0,0,0,.12)` | modals |

Hover card clickable : border `gray-300` + elevation-2. Jamais d'ombre portée lourde sur une card statique.

## 5. Composants

- **Button** : radius 8, weights 600, focus ring 2 px navy offset 2, transition 150 ms. Primary navy / Secondary white+border / Ghost transparent / Danger `#DC2626`.
- **Input** : h 40, border `gray-300`, radius 8, focus border navy + ring `rgba(27,58,107,.12)` 3 px, erreur border `red-600` + helper.
- **Card** : white, border `gray-200`, radius 12, header optionnel border-bottom `gray-100`.
- **Table** : sticky header `gray-50`, row hover `gray-50`, border-bottom `gray-100`, padding 12×16, tri chevron, checkbox colonne gauche.
- **Badge** : radius 6, 11-12 px, semibold ; jamais de red-500 en fond plein pour du texte blanc (utiliser red-600).
- **Skeleton** : `gray-200` + pulse 1,5 s ; variants text/card/row/table-row/avatar.
- **Empty state** : illustration SVG fine, titre 16 semibold, description 14, CTA navy.

## 6. Dark mode

- `next-themes`, attribut `class` sur `<html>`, préférence `localStorage`, script inline anti-FOUC.
- Fond `#0A0E1A`, card `#131A2B`, elevated `#1E2537`, border `#2A3348`, textes `#F1F5F9` / `#94A3B8`, brand `#2E65A9`.
- Compat layer `.dark` dans `globals.css` pour les utilitaires legacy (`bg-white`, `slate-*`).
- Charts : navy `#5C87BF`, red `#E63946`, axes `#2A3348`.
- Modals/toasts : fond card + border subtle, jamais de blanc pur.

## 7. Motion

`100/150/200/300 ms`, easing `cubic-bezier(0.4,0,0.2,1)`. Hover 150, press scale .98, page fade 150, modal 200, sheet 250, toast 200, skeleton 1,5 s. `prefers-reduced-motion` : durée 0,001 ms et itération 1 partout.

## 8. Logo

- `HPPLogo` (`src/components/hpp/logo.tsx`) : variantes `full` (jpg), `mark` (png carré), `monogram` (SVG).
- Header : mark 32 px + wordmark. Login : full 64-80 px. Landing : full + tagline.
- Zone de protection = 25 % de la hauteur. Ne jamais déformer, recadrer ou changer les couleurs.

## 9. Accessibilité

- Cibles tactiles ≥ 44×44 px, focus visible sur 100 % des interactifs, `aria-label` sur les boutons icônes.
- Ne pas porter d'information par la couleur seule (icône + texte).
- Ordre de tabulation logique, `lang="fr"` sur le document.
