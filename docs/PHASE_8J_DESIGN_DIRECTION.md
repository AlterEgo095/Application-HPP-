# PHASE 8J-2 — DIRECTION ARTISTIQUE

**Mood** : « Stripe meets Maersk » — la précision d'une fintech, la confiance d'un armateur B2B. Sobre, dense mais aéré, jamais décoratif. Chaque écran doit inspirer « votre cargaison est entre de bonnes mains ».

**Références** : Stripe Dashboard (données, whitespace), Linear (hiérarchie, motion), Vercel (typographie, contraste), Revolut Business (densité), Maersk.com et CMA CGM (univers maritime, navy).

## 1. Palette extraite du logo

Échantillonnage précis de `public/hpp-logo.jpg` (PIL, régions HPP / IMPORT / EXPORT / globe) :

| Zone | Hex brut échantillonné | Token retenu |
| --- | --- | --- |
| Texte HPP (navy) | `#103078` | **navy-500 `#1B3A6B`** (ancre digitale, 11,3:1 sur blanc) |
| IMPORT (red) | `#D83020` | **red-500 `#E63946`** (4,2:1 — accents et grands textes uniquement) |
| EXPORT (blue) | `#2050A8` | navy-400 `#5C87BF` / navy-600 `#16305A` |
| Globe | `#2860C0` | navy-400 `#5C87BF` à navy-300 `#8AA9D4` |

Le navy `#1B3A6B` est retenu comme ancre 500 : il conserve la teinte du logo tout en garantissant un contraste AAA sur blanc. Le red `#E63946` est réservé aux accents (4,17:1 : légal pour grands textes et UI, interdit en corps de texte sur blanc → utiliser `red-600 #C92E3A`, 5,34:1).

### Spectre navy (50 → 900)
`#F0F4FA · #DCE5F4 · #B8CBE8 · #8AA9D4 · #5C87BF · #2E65A9 · #1B3A6B · #16305A · #122648 · #0E1C36 · #0A1224`

### Spectre red (50 → 900)
`#FEF2F2 · #FDE4E6 · #FBC9CC · #F7A3A8 · #F27B83 · #E63946 · #C92E3A · #A8252E · #871D24 · #66161B`

### Neutrals (50 → 900)
`#F9FAFB · #F3F4F6 · #E5E7EB · #D1D5DB · #9CA3AF · #6B7280 · #4B5563 · #374151 · #1F2937 · #111827`

### Sémantiques
- success `#10B981` (texte : `#047857`) · warning `#F59E0B` (texte : `#B45309`) · danger `#DC2626` · info `#3B82F6` (texte : `#1D4ED8`).

### Dark mode
`bg #0A0E1A` · `card #131A2B` · `elevated #1E2537` · `border #2A3348` · `text #F1F5F9` / `#94A3B8` · brand `#2E65A9` · accent `#D63842`.

## 2. Règles d'usage

- **Navy dominant** : navigation, headers, brand areas, CTA primaire, liens.
- **Red parcimonieux** : 1-2 accents max par écran — badge critique, alerte, indicateur actif. Jamais de bloc rouge plein écran.
- **Fonds** : blanc / gray-50. Navy plein écran réservé au hero landing et au footer.
- **Contraste** : WCAG AA minimum (4,5:1 corps, 3:1 grands textes/UI). Le red-500 ne porte jamais de texte de corps sur blanc.
- **Élévation** : border 1 px + shadow subtile ; jamais d'ombre lourde sur une card statique.

## 3. Typographie

- **Geist Sans** (titres + corps) · **Geist Mono** (références `DEV-*`, `FAC-*`, montants).
- Display 48/56/64 (hero) · H1 36 · H2 28 · H3 22 · H4 18 · Body 16/15 · Small 14 · Caption 12 · Mono 14.
- `font-feature-settings: "tnum"` sur tableaux et montants (chiffres alignés).
- Tracking `-0.02em` sur Display/H1 ; weights 400 / 500 / 600 / 700.

## 4. Densité & layout

- Data-dense mais aéré : padding pages 16 (mobile) / 24 (tablet) / 32 (desktop), gap sections 24/32/48.
- Grille 4 px : éliminer les magic numbers (13, 15, 22 px).
- Desktop ≥ 1024 px : sidebar 248 px, contenu `max-w-6xl`, KPI 5 colonnes, tableaux sticky.
- Mobile : bottom nav conservée, cartes 2 colonnes, thumb targets 44 px.

## 5. Motion

- Durées : 100 ms micro · 150 ms rapide · 200 ms base · 300 ms lent.
- Easing : `cubic-bezier(0.4, 0, 0.2, 1)`.
- Hover : bg + shadow subtile (150 ms) · Press : scale 0,98 (100 ms) · Page : fade 150 ms · Modal : scale 0,95→1 + fade 200 ms.
- `prefers-reduced-motion` : toutes les animations désactivées, fallback instantané.

## 6. Illustrations & icônes

- SVG minimalistes : lignes fines 1,5 px, navy, accent red unique.
- Lucide (déjà en place), stroke 1,5-2 px, taille 16/20/24.
- Empty states : illustration + titre + description + CTA, jamais de spinner plein écran.

## 7. Ce que la direction ne fait pas

- Pas de rewrite fonctionnel, pas de nouveau flux, pas de changement d'API.
- Pas de dégradés violets, pas de glassmorphism, pas d'animations tape-à-l'œil.
- Pas de rouge en fond de page ou en bouton primaire.
