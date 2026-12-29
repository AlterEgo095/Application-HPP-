# PHASE 8A PLAN — Templates de documents & Signature électronique (1 page)

> Prérequis P0 **exécuté et vérifié le 2026-12-22** (cf. `docs/DECISIONS_LOG.md` D-P0-PHASE8 (e) :
> Phase 7.5 déployée en prod, TSC 0, Playwright 36/36, Vitest 441/441, npm 0 critical,
> QR scellé intact). Ce plan attend le **GO de la direction + les assets §(c)** avant la
> première ligne de code (règle d'or §18, identique audit Phase 8).

---

## 1. Objectif

Documents professionnels complets : en-tête/logo/mentions HPP sur devis, factures et
annexes + **signature manuscrite numérisée** de la direction, avec **fallback strict**
(comportement actuel conservé tant qu'aucun template ACTIVE) et **immuabilité
inchangée** des PDFs déjà émis (pdfHash figé, Phase 3 — interdit 5).

## 2. Modèles (additifs, audit §2.2 — zéro collision)

| Modèle | Rôle |
|---|---|
| `DocumentTemplate` | versionné par docType (QUOTE/INVOICE/ANNEX), champ `isActive` (1 actif/docType), contenu = config JSON (positions, visibilité blocs) |
| `DocumentHeader` | en-tête réutilisable : logo (URL/fichier scellé sha256), couleur, coordonnées, pied de page légal (NIF/RCCM via CompanyConfig) |
| `DocumentSignature` | image signature (PNG ≥800 px, scellée sha256 à l'upload), position/bloc cible, `appliedBy/At`, **jamais supprimée** (archivage) |

Migration : `deploy-vps/phase8A-migration.sql` **additive versionnée** + test sur copie
prod + garde `prisma migrate diff` vide après application (procédure prouvée en P0 :
backup T0 → transaction `BEGIN/COMMIT/.bail` → vérifs → smoke).

## 3. Services & endpoints

- `src/lib/hpp-document-templates.ts` : résolution du template ACTIVE par docType,
  fallback = comportement actuel ; **pré-chauffe `getCompanyData()` hors tx** (D-P7.5-8).
- `hpp-pdf.tsx` : les 3 renderers reçoivent le template + signature (overlay PNG) ;
  test E2E sur une facture Phase 3 existante ⇒ **hash du PDF pré-8A inchangé**.
- API ADMIN : CRUD templates (draft→active, 1 actif/docType), upload signature
  (validation PNG + dimensions + sha256, stockage scellé), preview séparé
  (`/api/gestion/templates/preview` — ne crée rien, ne fige rien).
- Audit : `TEMPLATE_CREATED/UPDATED/ACTIVATED`, `SIGNATURE_UPLOADED/APPLIED` (~10 actions,
  aucune collision avec les 92+ existantes).

## 4. UI (1 page + intégrations)

- `/gestion/more/templates` : liste par docType, éditeur simple (case-type/JSON guidé),
  preview live, upload signature (aperçu + badge sha256), activation avec confirmation.
- Émission devis/facture : bandeau « Template actif vN » ; si aucun → statu quo.

## 5. Chantier 0 de 8A (dette P0 reportée — premier jour)

1. **Unification toasts** (18 fichiers `use-toast` → sonner, 30 fichiers déjà sonner).
2. Majors npm différées : `sharp@0.35.6`, `@mdxeditor/editor@4.6.5` (high résiduels).
3. Réalignement staging (DB colonnes 7.5 + suppression `custom.db` 0-byte root-owned)
   OU décision « staging abandonné » (D-P8-7 prod-direct).
4. Scripts npm `test` / `test:e2e` + nettoyage des 5 warnings lint.

## 6. Critères d'acceptation

- [ ] Vitest 441+X verts · Playwright 36+X verts · TSC 0 · lint 0 erreur
- [ ] Factures/devis **pré-8A régénérables à l'identique** (hash identique, test)
- [ ] Signature scellée (sha256 à l'upload, vérifiée à l'émission)
- [ ] Fallback sans template = zéro changement de rendu
- [ ] Déploiement prod : backup T0 + smoke complet + sceau QR inchangé (convention P0)

## 7. Dépendances direction (bloquantes, sous 48 h — confirmées par la direction)

Signature PNG ≥800 px fond transparent · logos HPP (couleur/blanc/mono) · valeurs
Settings (NIF, RCCM, adresse, CGV, numéros M-Pesa/Orange/Airtel/banque — saisie
directe dans `/gestion/more/settings`, page opérationnelle) · modèles documents
existants sinon templates standard · validation des 4 textes consentement §6.1 (8D).

## 8. Estimation : 3–4 jours (audit §7.1) — séquence : chantier 0 → migration → service → PDF → UI → tests → déploiement.
