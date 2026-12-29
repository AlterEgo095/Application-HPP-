# HPP QR Experience — Documentation technique et de déploiement

**Composant** : page web publique accessible après scan du QR code officiel HPP.
**Stack** : Next.js 16 (App Router) · TypeScript 5 · Tailwind CSS 4 · shadcn/ui · Framer Motion · react-hook-form + zod.
**Route** : `/` (unique route visible). API backend : `/api/quote`, `/api/track`.

---

## 1. Démarrage local

```bash
bun install          # si dépendances manquantes
bun run dev          # démarre sur http://localhost:3000 (port 3000 uniquement)
bun run lint         # vérification de la qualité du code
```

Le serveur de développement tourne en arrière-plan. La page est servie sur `/`.

---

## 2. Structure du projet (fichiers HPP)

```
src/
├── app/
│   ├── layout.tsx              # Métadonnées SEO, JSON-LD Organization, favicon, police
│   ├── page.tsx                # Route unique — monte <HppQrExperience />
│   └── api/
│       ├── quote/route.ts      # POST — réception et stockage des demandes de devis
│       └── track/route.ts      # POST — mesure d'audience et de conversion
├── components/hpp/
│   └── hpp-qr-experience.tsx   # Composant client principal (toutes les sections)
├── lib/
│   ├── hpp-config.ts           # Configuration centralisée (source unique de vérité)
│   └── tracking.ts            # Helper de mesure (client)
└── app/globals.css             # Charte graphique HPP (navy/rouge/blanc)
public/
├── hpp-logo.jpg                # Logo officiel HPP (intégré sans déformation)
└── favicon.ico.png             # Favicon généré depuis le logo
data/                           # Stockage fichier (créé au runtime)
├── quote-requests.json         # Demandes de devis reçues
└── events.json                 # Journal d'événements (anonyme)
```

---

## 3. Configuration centralisée

Toutes les données institutionnelles, commerciales et de contact sont centralisées dans **`src/lib/hpp-config.ts`**. C'est la **source unique de vérité** : aucune coordonnée n'est dispersée dans les composants.

Chaque donnée porte un `status` :
- `'confirmed'` — information établie par les sources (mémo + supports visuels cohérents).
- `'toConfirm'` — information déclarée ou divergente — **à valider par la direction**.

Les éléments `'toConfirm'` ne sont **pas présentés comme officiels** sur la page publique : le frontend rend un état explicite (« à confirmer », « à venir », bouton désactivé).

### Configuration des coordonnées (à valider avant mise en production)

| Champ | Fichier | Ligne(s) | État actuel |
|---|---|---|---|
| Téléphones (RDC) | `hpp-config.ts` → `phones` | — | `toConfirm` (cohérents sur 3+ supports) |
| WhatsApp (Dubaï) | `hpp-config.ts` → `whatsapp` | — | `toConfirm` |
| E-mail | `hpp-config.ts` → `email.address` | — | `null` (3 variantes contradictoires) |
| Adresse précise | `hpp-config.ts` → `address.full` | — | `null` (3 variantes) — commune Limete confirmée |
| Site web / domaine | `hpp-config.ts` → `website.url` | — | `null` (non vérifié) |
| Réseaux sociaux | `hpp-config.ts` → `socials[].url` | — | `null` (aucun compte officiel confirmé) |
| Brochure | `hpp-config.ts` → `brochure.available` | — | `false` (aucune brochure validée) |
| Statut juridique | `hpp-config.ts` → `legal.legalName` | — | `null` (à confirmer) |

**Procédure de mise à jour** : éditer `hpp-config.ts`, passer les `status` à `'confirmed'` et renseigner les valeurs validées, puis redéployer. Le frontend rend automatiquement les éléments fonctionnels (e-mail cliquable, brochure téléchargeable, réseaux sociaux actifs).

---

## 4. Variables d'environnement

Le frontend public n'expose **aucune clé secrète**. Les éléments configurables sont en clair dans `hpp-config.ts` (données institutionnelles publiques).

Variables optionnelles (à définir dans `.env.local` pour la production) :

| Variable | Usage | Défaut |
|---|---|---|
| (aucune clé secrète requise) | — | — |

> **Sécurité** : ne jamais placer de clé API privée, de secret SMTP ou d'identifiant d'administration dans le code frontend. Les intégrations sensibles (e-mail transactionnel, paiement) se font côté serveur via les routes API.

---

## 5. API backend

### POST `/api/quote` — Demande de devis
- Validation stricte côté serveur (zod) : nom, contact, service, consentement obligatoires.
- Anti-spam : champ honeypot (`company_website`) + limitation de débit (5 demandes / 10 min / IP).
- Stockage réel : `data/quote-requests.json` (id, timestamp, IP, champs, statut).
- Référence générée : `HPP-<année>-<seq>`.
- Confirmation renvoyée **uniquement après stockage effectif**.
- Réponses : `200` (succès), `400` (validation), `429` (limite), `500` (stockage).

### POST `/api/track` — Mesure d'audience
- Événements autorisés uniquement (liste blanche) : `qr_page_view`, `phone_click`, `whatsapp_click`, `email_click`, `service_view`, `destination_click`, `social_click`, `brochure_download`, `vcard_download`, `quote_start`, `quote_submit_success`, `quote_submit_error`, `cta_devis`, `cta_contact`.
- Stockage : `data/events.json` (comptage agrégé, 10 000 derniers max).
- **Aucune donnée personnelle** : événement + horodatage + session anonyme volatile.
- Agrégats consultables via `GET /api/track` (total, par événement, par source — dont `qr`).

### Intégrations à configurer (non incluses, documentées)
| Intégration | Statut | Dépendance |
|---|---|---|
| Notification e-mail des demandes | À configurer | Service SMTP / e-mail transactionnel (les demandes sont stockées même sans e-mail) |
| WhatsApp Business API | Futur (Phase 6) | Solution BSP officielle Meta |
| Paiement en ligne | Hors périmètre | PSP (non requis pour cette version) |
| GTM / GA4 | Optionnel | `hpp-config.ts → analytics.gtmId/ga4Id` (laissés à `null` par défaut ; mesure interne déjà active) |

---

## 6. Mesure des performances commerciales

Les événements suivants sont mesurés (via `/api/track` + `window.dataLayer` pour future intégration GTM/GA4) :

- `qr_page_view` — ouverture de la page (avec `source=qr` si provenance QR).
- `phone_click`, `whatsapp_click`, `email_click` — clics de contact.
- `service_view` — consultation d'un service (id du service).
- `destination_click`, `social_click` — clics destinations / réseaux.
- `brochure_download`, `vcard_download` — téléchargements.
- `quote_start`, `quote_submit_success`, `quote_submit_error` — parcours de devis.

La conversion commerciale (`quote_submit_success`) n'est comptabilisée qu'**après stockage confirmé** de la demande.

---

## 7. QR code officiel

### Principe
Le QR code pointe vers une **URL courte, officielle, stable et contrôlée par HPP**. Les informations ne sont pas codées dans le QR (maîtrise de la destination côté serveur, actualisable sans réimpression).

### Génération du QR final (à exécuter après validation du domaine)
Script : `gen_qr_production.py`

```bash
# Définir l'URL officielle validée, puis générer SVG + PNG 300dpi
HPP_QR_URL="https://www.domaine-officiel-hpp.example/" python3 gen_qr_production.py
# → produit QR_HPP_official.svg + QR_HPP_official.png (correction Q, zone calme 4 modules)
```

> **Le QR final ne sera généré qu'après validation du domaine officiel et de sa propriété par HPP.** Une maquette de démonstration (URL `example.com`, clairement non officielle) est disponible dans `livrables/QR_code_HPP_maquette.*`.

### Tests avant impression
- Lecture sur plusieurs smartphones (Android / iOS), plusieurs applications de scan.
- Vérification de la destination.
- Tests sur supports imprimés (carte de visite, flyer, roll-up, facture).
- Respect : contraste noir/blanc, zone calme ≥ 4 modules, niveau de correction Q (30 %).

---

## 8. Déploiement

### Pré-requis
- Node.js 20+ (ou runtime Bun).
- Nom de domaine officiel enregistré et propriété HPP.
- Hébergement HTTPS (Vercel, ou VPS avec Caddy/Nginx + certificat Let's Encrypt).

### Étapes
1. **Valider les données** dans `hpp-config.ts` (coordonnées, statut juridique, domaine).
2. **Définir `metadataBase`** dans `src/app/layout.tsx` (remplacer `https://hpp.example` par le domaine officiel).
3. **Déposer la brochure** validée dans `public/brochure/HPP-brochure.pdf` et passer `brochure.available` à `true`.
4. **Configurer les réseaux sociaux** : renseigner `socials[].url` après création des comptes officiels.
5. **Générer le QR final** : `HPP_QR_URL=<domaine> python3 gen_qr_production.py`.
6. **Déployer** : `bun run build` puis servir, ou déployer sur Vercel.
7. **Tester** : parcours complet (scan QR → page → contact/devis), formulaire, liens.
8. **Activer HTTPS** et rediriger le trafic HTTP vers HTTPS.

### Sauvegardes
- `data/quote-requests.json` et `data/events.json` : sauvegarde quotidienne (contient les demandes commerciales reçues).

---

## 9. Sécurité et confidentialité

- HTTPS obligatoire en production.
- Validation serveur (zod) sur toute soumission.
- Anti-spam (honeypot + rate-limit).
- Aucune exposition de secret, de clé API ou d'interface d'administration côté frontend.
- Mesure respectueuse de la vie privée (comptage agrégé, session anonyme volatile, aucune donnée personnelle collectée par la mesure).
- Les données du formulaire (nom, contact, e-mail, message) sont stockées dans `data/quote-requests.json` (serveur) — à protéger par les accès serveur.

---

## 10. Tests réalisés (vérification E2E via Agent Browser)

| Test | Résultat |
|---|---|
| Compilation (lint) | ✅ 0 erreur |
| Page `/` HTTP 200, rendu sans écran blanc | ✅ |
| Titre de page `HPP Import-Export — QR Experience` | ✅ |
| Logo HPP intégré (header, hero, footer), non déformé | ✅ |
| Charte navy/rouge/blanc respectée | ✅ |
| Sections rendues (hero, à propos, services, destinations, processus, contact, ressources, devis, footer) | ✅ |
| Accordion services ouvrable (ex. « Sourcing ») | ✅ |
| Destinations avec badges « à confirmer » pour relais non vérifiés | ✅ |
| Liens `tel:` (2 numéros RDC) fonctionnels | ✅ |
| Lien `wa.me` WhatsApp fonctionnel | ✅ |
| Lien Google Maps (Limete, Kinshasa) fonctionnel | ✅ |
| E-mail désactivé (« à confirmer » — 3 variantes contradictoires) | ✅ (honnête) |
| Réseaux sociaux en « à venir » (aucun compte officiel confirmé) | ✅ (honnête) |
| Brochure « en cours de validation » (aucune brochure validée) | ✅ (honnête) |
| vCard téléchargeable (événement `vcard_download` enregistré) | ✅ |
| Formulaire : validation des champs obligatoires (4 messages) | ✅ |
| Formulaire : soumission valide → succès + référence `HPP-2026-0001` | ✅ |
| Demande réellement stockée dans `data/quote-requests.json` | ✅ |
| Conversion mesurée (`quote_submit_success`) après stockage | ✅ |
| Barre de contact collante en mobile (Appeler / WhatsApp / Devis) | ✅ |
| Responsive mobile (390×844) et desktop (1280×800) | ✅ |
| Aucune erreur console / hydration | ✅ |
| Métadonnées SEO + OpenGraph + JSON-LD Organization | ✅ |
| Favicon HPP | ✅ |

---

## 11. Informations HPP restant à valider

Voir `src/lib/hpp-config.ts` (champs `status: 'toConfirm'`). Priorités :

1. **Nom de domaine officiel** (pour le QR final, la canonical, metadataBase).
2. **Téléphones et WhatsApp** (valider les numéros issus des supports).
3. **Adresse e-mail officielle unique** (3 variantes sur les supports).
4. **Adresse physique précise** (3 variantes — commune Limete confirmée).
5. **Statut juridique + numéros RCCM/NIF** (mentions légales).
6. **Comptes sociaux officiels** (création + URLs).
7. **Brochure officielle** (PDF validé à déposer).
8. **Signification de l'acronyme** (« Harmonie Pick and Pay »).

---

## 12. Dépendances externes

| Dépendance | Statut | Note |
|---|---|---|
| Next.js 16, React 19, TypeScript 5 | Installé | Stack du projet |
| Tailwind CSS 4, shadcn/ui | Installé | Composants UI |
| Framer Motion | Installé | Animations discrètes (respect `prefers-reduced-motion`) |
| react-hook-form + zod + @hookform/resolvers | Installé | Formulaire de devis |
| lucide-react | Installé | Icônes |
| Service SMTP / e-mail transactionnel | À configurer | Pour la notification e-mail des demandes (non requis au lancement — stockage actif) |
| WhatsApp Business API | Futur | Via BSP officiel (Phase 6) |
| Nom de domaine + hébergement HTTPS | À valider | Propriété HPP |

---

## 13. Aperçu de l'interface

Captures disponibles dans `docs/` :
- `preview-desktop.png` — vue desktop (1280×800), page complète.
- `preview-mobile.png` — vue mobile (390×844), page complète avec barre collante.
- `preview-form-validation.png` — formulaire avec messages de validation.
