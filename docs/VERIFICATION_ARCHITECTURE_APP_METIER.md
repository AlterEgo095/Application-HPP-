# VÉRIFICATION D'ARCHITECTURE ET PLAN D'IMPLÉMENTATION
## Application métier HPP — Portail client + Application de gestion interne
### Préambule : ce document est produit AVANT tout début d'implémentation, conformément à l'exigence de re-vérification de l'architecture et des précisions du cahier des charges (document de référence : `livrables_src/06_Cahier_des_Charges.md` / `06_Cahier_des_Charges_HPP.docx`). Aucune ligne de code applicative n'a été écrite à ce stade.

---

## 1. État actuel confirmé (base de départ)

| Élément | État |
|---|---|
| QR Experience en production | ✅ `https://qr.hpph.net` (Next.js 16.1.3 standalone, PM2 `hpp-qr` id 23, port interne `127.0.0.1:3006`, répertoire `/opt/HPP-QR/`) |
| Reverse proxy | ✅ nginx 1.24 (site `qr.hpph.net`, TLS Let's Encrypt valide → 14/01/2027, proxy orange Cloudflare) |
| Base de données | ✅ SQLite persistant `/opt/HPP-QR/db/custom.db` (hors build → survit aux redéploiements) |
| Tables existantes | `QuoteRequest` (demandes publiques), `AnalyticsEvent` (+ User/Post boilerplate **à remplacer**) |
| Sauvegardes | ✅ cron quotidien 03:30 (rétention 14 j) + procédure de restauration testée |
| Stack | Next.js 16 / TypeScript 5 / Tailwind 4 / shadcn/ui / Prisma 6 / zod / react-hook-form |
| Infra VPS | Ubuntu 24.04, Docker + mailcow, MinIO, qdrant, fail2ban, UFW (80/443 Cloudflare uniquement) |

---

## 2. Ce que dit le cahier des charges — vérification section par section

### 2.1 Périmètre de la « vraie application » (cahier des charges §7 + mémo §8.2-8.3)

| Composant | MVP défini | Statut d'analyse |
|---|---|---|
| **Application de gestion interne** (§7.2) | CRM clients/prospects · demandes de cotation · devis & commandes · expéditions · gestion documentaire · fournisseurs/partenaires · paiements · utilisateurs & permissions de base · notifications/historique · tableau de bord · journaux d'audit | ✅ Clair et complet — c'est le cœur de la « vraie application » |
| **Portail client** (§7.1) | Création de compte (avec **validation HPP anti-fraude**) · demandes de devis · validation d'offres · commandes · historique · **suivi expéditions par étapes** · documents autorisés · factures/reçus · réclamations · messagerie | ✅ Clair — dépend des données produites par la gestion interne |
| **Automatisation** (§7.3) | webhooks site→CRM · e-mails transactionnels · notifications internes · génération PDF devis/factures · centralisation des demandes | ✅ Clair — e-mails conditionnés à une config SMTP (décision) |
| WhatsApp Business / paiements / API partenaires | phase ultérieure | ✅ Hors périmètre MVP (cohérent avec la mission) |

### 2.2 Points du cahier des charges à RESPECTER impérativement (vérifiés)
1. **§7.1** : le suivi d'expédition est « statut par étape », mis à jour par HPP — **jamais présenté comme temps réel** tant qu'aucune intégration transporteur n'existe.
2. **§7.1** : la création de compte client passe par une **validation HPP** (anti-fraude) → compte créé = statut `PENDING` → approuvé par un opérateur.
3. **§8.2** : MFA sur les comptes critiques · comptes nominatifs · moindre privilège · sauvegardes testées.
4. **§7.2** : les rôles de base MVP sont **commercial / opérations / admin** (+ CLIENT pour le portail).
5. **§14 (registre)** : statut juridique, devises, tarifs, adresses précises restent « à confirmer » → le MVP doit fonctionner **sans** ces informations (champs libres / « sur devis »).
6. **§16** : aucune fonction simulée — chaque fonctionnalité doit être réellement opérationnelle.
7. **Budget (§12)** : « Outils logiciels de gestion : 70 USD, paiement unique, **sans renouvellement périodique** » + hébergement déjà payé (VPS existant) → **zéro abonnement SaaS supplémentaire** : tout doit tourner sur le VPS avec des outils libres/gratuits.

### 2.3 Écarts et précisions identifiés entre le cahier des charges et la réalité actuelle

| # | Point du cahier des charges | Vérification / ajustement acté |
|---|---|---|
| E1 | « Séparation front/back : site institutionnel, portail client et application de gestion **distincts mais interconnectés** » (§8.5) | **Précisé** : « distincts » = 3 espaces fonctionnels distincts (public / portail / gestion) avec **authentifications et rôles séparés**, au sein d'**un seul déploiement** Next.js (un processus PM2, une base). Justification : budget (§12 — zéro coût récurrent additionnel), VPS déjà provisionné, maintenance unique. La séparation physique en 3 sous-domaines reste **possible plus tard** sans réécriture (nginx Host-routing sur le même process). |
| E2 | « Base de données (si nécessaire) : SQL (PostgreSQL, MySQL) ou NoSQL » (§8.1) | **Précisé** : SQLite (déjà en production pour les demandes) = SQL relationnel, ACID, **0 €**, adapté au volume MVP (mono-opérateur). Chemin d'évolution documenté vers PostgreSQL (conteneur dédié) si croissance multi-utilisateurs intensive. Migration Prisma = changement de provider uniquement. |
| E3 | « Gestion documentaire : stockage et récupération PDF » (§7.2) | **Précisé** : filesystem `/opt/HPP-QR/uploads/` (hors build, sauvegardé avec la base) — cohérent avec SQLite + VPS. MinIO existe sur le VPS mais appartient à une autre application → **non utilisé** (découplage). |
| E4 | « E-mails transactionnels : abonnement tiers » (§7.3) | **Décision requise** (voir décisions D3) : palier gratuit (Brevo 300 j⁻¹ / Resend 100 j⁻¹) maintenant, ou report en phase 2 (les demandes restent stockées sans SMTP — déjà démontré). |
| E5 | « Génération automatique de devis, factures et documents PDF » (§7.3) | **Précisé** : génération côté serveur avec `@react-pdf/renderer` (libre, sans dépendance native) — à installer (décision D4). |
| E6 | La demande de devis publique (`QuoteRequest`) existe déjà en production | **Réutilisé** : elle devient le **point d'entrée du pipeline commercial** (statuts `new → triaged → converted`), convertissable en `Client` + `Quote` depuis la gestion interne — pas de refonte. |
| E7 | Le cahier des charges classe portail client (Phase 6) et gestion (Phase 5) **après** le site (Phase 3) | **Réaligné** : le site institutionnel = QR Experience **déjà en production** (phases 1-4 réalisées) → la « vraie application » démarre maintenant, conformément à la feuille de route. |
| E8 | Authentification (§8.2 MFA obligatoire sur comptes critiques) | **Précisé** : MVP = comptes nominatifs + mots de passe forts (bcrypt) + verrouillage anti-bruteforce + **journal d'audit** ; MFA TOTP (libre, `otplib`) pour les rôles staff en **durcissement (phase 6)** — décision D5. |

---

## 3. Architecture cible VÉRIFIÉE

### 3.1 Vue d'ensemble
```
                    ┌─────────────────────────── Cloudflare (proxy orange) ──────────────────────────┐
                    │                                                                               │
   Visiteur ────────┤ https://qr.hpph.net          ← site public (QR Experience) — existant          │
   Client ──────────┤ https://qr.hpph.net/portail  ← portail client (auth CLIENT)   — NOUVEAU       │
   Équipe HPP ──────┤ https://qr.hpph.net/gestion  ← gestion interne (auth staff)   — NOUVEAU       │
                    │                                                                               │
                    └──────────────────────────────┬────────────────────────────────────────────────┘
                                                   │ nginx (TLS LE, proxy_pass)
                                                   ▼
                                   ┌───────────────────────────────────┐
                                   │  Next.js 16 standalone (PM2 hpp-qr)│
                                   │  127.0.0.1:3006                    │
                                   │  ┌─────────┐ ┌────────┐ ┌───────┐ │
                                   │  │ /public │ │/portail│ │/gestion│ │
                                   │  └────┬────┘ └───┬────┘ └───┬───┘ │
                                   │       │  /api/* (API-first, RBAC)│  │
                                   │       └──────────┬───────────────┘     │
                                   └──────────────────┼─────────────────────┘
                                                      ▼
                                   ┌───────────────────────────────────┐
                                   │  SQLite /opt/HPP-QR/db/custom.db  │  ← base UNIQUE persistante
                                   │  (Prisma, ACID)                    │     hors build, sauvegardée
                                   └──────────────────┬────────────────┘     quotidiennement
                                                      ▼
                                   ┌───────────────────────────────────┐
                                   │  /opt/HPP-QR/uploads/  (documents)│  ← hors build, sauvegardés
                                   └───────────────────────────────────┘
```

### 3.2 Choix actés (et pourquoi)
| Décision | Choix | Justification (cahier des charges + réalité) |
|---|---|---|
| Framework | Next.js 16 App Router (existant) | §8.1 : framework pour « évolutivité si portail client + CRM » — déjà en production |
| Déploiement | 1 process PM2 (hpp-qr existant), routes `/portail` + `/gestion` | E1 — simple, sécurisé, maintenable, 0 € additionnel ; migration sous-domaines possible sans réécriture |
| Base de données | SQLite persistant existant (1 base) | E2 — SQL/ACID, 0 €, volume MVP ; évolution PostgreSQL documentée |
| Auth | NextAuth v4 (credentials + JWT httpOnly) + bcryptjs | présent dans les dépendances ; comptes nominatifs, sessions sécurisées |
| RBAC | 4 rôles : `ADMIN`, `COMMERCIAL`, `OPERATIONS`, `CLIENT` | §7.2 rôles de base + CLIENT portail |
| Documents | filesystem `/opt/HPP-QR/uploads/` | E3 — hors build, sauvegardé, Découplé de MinIO |
| PDF | `@react-pdf/renderer` (à installer) | E5 — libre, sans dépendance native |
| E-mails | différé ou palier gratuit | E4 — **décision D3** |
| MFA | TOTP `otplib` phase durcissement | E8 — **décision D5** |
| Hébergement | VPS existant (0 € additionnel) | §12 budget : aucun renouvellement périodique prévu |

### 3.3 Arborescence applicative prévue
```
src/
├── app/
│   ├── page.tsx                       # QR Experience (existant, inchangé)
│   ├── api/quote, /api/track          # existants (inchangés)
│   ├── api/auth/[...nextauth]/route.ts      # NextAuth (NOUVEAU)
│   ├── api/gestion/...                      # API staff (RBAC ADMIN/COMMERCIAL/OPERATIONS)
│   ├── api/portail/...                      # API client (RBAC CLIENT)
│   ├── portail/                             # Portail client (route group (client))
│   │   ├── page.tsx (dashboard client)      #   devis, commandes, expéditions, documents
│   │   ├── devis, expeditions, documents, reclamations
│   │   └── connexion, inscription           # inscription → statut PENDING
│   └── gestion/                             # Gestion interne (route group (staff))
│       ├── page.tsx (tableau de bord)       # KPI commerciaux + opérationnels
│       ├── clients, demandes, devis, commandes, expeditions, documents, paiements, utilisateurs, journal
│       └── connexion                        # comptes staff nominatifs
├── lib/
│   ├── auth.ts, rbac.ts, audit.ts, pdf/…    # fondations NOUVELLES
│   └── hpp-config.ts                        # existant (inchangé)
prisma/schema.prisma                         # modèle métier COMPLET (remplace le boilerplate User/Post)
```
- `/gestion/*` : `noindex` (robots + en-tête), accessible uniquement authentifié staff.
- `/portail/*` : accessible aux comptes clients **approuvés** (statut `PENDING` → accès refusé avec message).
- Les API de gestion/portail valident systématiquement **session + rôle + propriété des données** (un client ne voit que ses données).

---

## 4. Modèle de données métier (spécification Prisma)

> Une seule base SQLite (`custom.db`), Prisma + `db push` contrôlé. Les tables boilerplate `User`/`Post` sont **remplacées**. `QuoteRequest` et `AnalyticsEvent` sont **conservés** (en production).

```prisma
enum Role          { ADMIN COMMERCIAL OPERATIONS CLIENT }
enum ClientType    { PARTICULIER ENTREPRISE }
enum ClientStatus  { PROSPECT ACTIVE ARCHIVED }
enum QuoteReqStatus{ NEW TRIAGED CONVERTED REJECTED }
enum QuoteStatus   { DRAFT SENT ACCEPTED REJECTED EXPIRED }
enum OrderStatus   { CONFIRMED IN_PROGRESS SHIPPED DELIVERED CANCELLED }
enum ShipmentMode  { AIR SEA_LCL SEA_FCL PARCEL }
enum ShipmentStatus{ COLLECTED IN_TRANSIT CUSTOMS DELIVERED }
enum DocumentKind  { QUOTE INVOICE RECEIPT BL AWB OTHER }
enum PaymentMethod { CASH BANK_TRANSFER MOBILE_MONEY OTHER }
enum PaymentStatus { PENDING PARTIAL PAID REFUNDED }
enum ClaimStatus   { OPEN IN_REVIEW RESOLVED CLOSED }
enum NotifChannel  { EMAIL WHATSAPP INTERNAL }
enum NotifStatus   { QUEUED SENT FAILED }

model User {
  id            String   @id @default(cuid())
  email         String   @unique
  passwordHash  String
  name          String
  role          Role     @default(CLIENT)
  clientId      String?            // liaison compte client ↔ fiche CRM
  isActive      Boolean  @default(true)
  lastLoginAt   DateTime?
  createdAt/updatedAt
}
model Client {                    // CRM
  id, type ClientType, name, contactName?, phone, whatsapp?, email?,
  address?, city?, country?, taxId?,   // taxId = NIF (à confirmer par la direction)
  status ClientStatus @default(PROSPECT), notes?, ownerUserId?(→User),
  quoteRequests QuoteRequest[] quotes Quote[] orders Order[] shipments Shipment[]
  documents Document[] payments Payment[] claims Claim[]
  timestamps + index(status)
}
model QuoteRequest {              // EXISTANT (enrichi)
  … existant …
  clientId String?               // lié au CRM après conversion
  status QuoteReqStatus @default(NEW)
  triagedByUserId?, convertedQuoteId?
}
model Quote {                     // Devis
  id, reference @unique, clientId→Client, quoteRequestId?,
  status QuoteStatus, currency String @default("USD"),
  items String                   // JSON [{designation, qty, unitPrice}]
  totalAmount Float, validUntil DateTime?, notes?,
  createdByUserId→User, pdfPath?                // PDF généré
  timestamps
}
model Order {                     // Commande
  id, reference @unique, clientId, quoteId?, service String,
  origin?, destination?, status OrderStatus, currency, amount Float,
  paidAmount Float @default(0), notes?, createdByUserId, timestamps
  payments Payment[] shipment Shipment?
}
model Shipment {                  // Expédition (suivi par étapes)
  id, reference @unique, orderId?, clientId, mode ShipmentMode,
  origin?, destination?, awbOrBl?,                // référence transport (AWB/B-L)
  status ShipmentStatus @default(COLLECTED),
  etd DateTime?, eta DateTime?, notes?, createdByUserId, timestamps
  events ShipmentEvent[]
}
model ShipmentEvent {             // Historique d'étapes (suivi client)
  id, shipmentId→Shipment, status ShipmentStatus, label String, note?, occurredAt DateTime
}
model Document {                  // Gestion documentaire
  id, kind DocumentKind, fileName, filePath, mimeType, size Int,
  clientId?, quoteId?, orderId?, shipmentId?, uploadedByUserId, timestamps
}
model Payment {                   // Paiements
  id, clientId→Client, orderId?, amount Float, currency String @default("USD"),
  method PaymentMethod, status PaymentStatus @default(PENDING),
  reference?, paidAt?, notes?, recordedByUserId, timestamps
}
model Claim {                     // Réclamations (portail)
  id, clientId, shipmentId?, orderId?, subject, description,
  status ClaimStatus @default(OPEN), resolution?, resolvedAt?, timestamps
}
model Notification {              // Journal des notifications (e-mail/interne)
  id, channel NotifChannel, recipient String, subject?, body?,
  status NotifStatus @default(QUEUED), relatedType?, relatedId?, sentAt?, error?, createdAt
}
model AuditLog {                  // Journal d'audit (traçabilité)
  id, userId?, action String, entity String, entityId String?,
  meta String?, ip?, createdAt + index(userId), index(entity)
}
```
(Raccourci de notation : les champs `id/timestamps/index` standard sont détaillés dans le schéma final.)

**Points clés du modèle :**
- `QuoteRequest.clientId` + `status` (NEW/TRIAGED/CONVERTED/REJECTED) → le **pipeline commercial** démarre de la demande publique existante (aucune perte de données, les 2 demandes actuelles restent exploitables).
- Références lisibles : `DEV-2026-0001` (devis), `CMD-2026-0001` (commande), `EXP-2026-0001` (expédition), continuité avec `HPP-2026-000N` (demandes).
- `ShipmentEvent` = suivi **par étapes** (COLLECTED → IN_TRANSIT → CUSTOMS → DELIVERED) mis à jour par OPERATIONS/ADMIN — jamais présenté comme temps réel (§7.1).
- `AuditLog` journalise les actions sensibles (connexion, création/modification/suppression, changement de statut).
- Les montants en `Float` + devise paramétrable (`USD` par défaut — **décision D4** sur la/les devises).

---

## 5. Sécurité et conformité (implémentation)
| Mesure | Implémentation concrète |
|---|---|
| Comptes nominatifs | Table `User`, un compte par personne, rôles assignés par ADMIN |
| Mots de passe | `bcryptjs` (hash, coût 12) + politique minimale (12 caractères) |
| Sessions | NextAuth JWT, cookie `httpOnly`+`secure`, expiration 8 h (staff) / 30 j (client) |
| RBAC | Middleware Next.js + vérification serveur systématique (`requireRole`) + vérification de propriété (client ↔ données) |
| Anti-bruteforce | Rate-limit `/api/auth/login` (5/10 min/IP, comme `/api/quote`) + fail2ban nginx déjà présent |
| Journal d'audit | Écriture `AuditLog` sur : login, CRUD clients/devis/commandes/expéditions/documents/paiements/utilisateurs, changements de statut |
| Validation | zod sur **toutes** les entrées API (déjà le cas pour `/api/quote`) |
| Données clients | HTTPS (CF→origine full), cookies sécurisés, chiffrement au repos = permissions fichiers (0600 base + uploads), accès serveur uniquement |
|Sauvegardes| Base + `/opt/HPP-QR/uploads/` incluses dans le cron quotidien existant (extension du `backup.sh`) + restauration testée |
| noindex | `/gestion` + `/portail` exclus de l'indexation (robots + en-tête) |
| MFA | TOTP pour les rôles staff — **phase durcissement (D5)** |

---

## 6. Phasage d'implémentation (MVP → complet)

> Chaque étape est livrée, testée et déployée avant de passer à la suivante. Aucune fonction simulée.

| Étape | Contenu | Livrables testables | Critères de validation |
|---|---|---|---|
| **1. Fondations** | Schéma Prisma métier complet + NextAuth (credentials) + RBAC + shell UI (sidebar gestion / layout portail) + AuditLog + seed du premier compte ADMIN (identifiants remis hors canal) | `/gestion` accessible avec compte admin ; `/portail` protégé ; audit des connexions | connexion OK, RBAC effectif, `nginx -t` OK, autres apps intactes |
| **2. CRM + demandes** | Clients (CRUD, conversion d'une `QuoteRequest` en Client), pipeline des demandes (NEW→TRIAGED→CONVERTED), tableau de bord (KPI : demandes, devis, commandes, chiffre) | fiches clients créées/éditées ; demandes publiques triées et convertibles | donnée créée = visible + persistante après restart ; audit alimenté |
| **3. Devis + commandes + paiements** | Devis (création/édition/statuts + **PDF téléchargeable**), transformation devis→commande, enregistrement des paiements (statuts) | devis PDF générés réellement ; commande créée depuis devis ; paiements tracés | PDF s'ouvre ; référence DEV-… unique ; montants cohérents |
| **4. Expéditions + documents** | Expéditions (création, mode, AWB/B-L, statuts par étapes + historique), upload/liste de documents (PDF facture, B/L…) | suivi par étapes modifiable par OPERATIONS ; documents téléversés listés/téléchargeables | étapes visibles côté client ; fichiers préservés hors build |
| **5. Portail client** | Inscription (PENDING) + approbation staff ; dashboard client : devis reçus, commandes, suivi expéditions, documents, réclamations (création + suivi) | un client approuvé voit SES données uniquement ; réclamation créable/suivable | isolation des données vérifiée (comptes croisés) ; workflow d'approbation opérationnel |
| **6. Durcissement + notifications** | MFA TOTP (staff), notifications e-mail (si SMTP configuré — D3), rapports simples, extension sauvegarde aux uploads, purge des données de test | MFA actif ; e-mails réels si configuré ; backups incluant uploads | restauration testée ; aucune régression QR |

**Hors périmètre (confirmé)** : paiements en ligne, WhatsApp Business API, intégrations transporteurs temps réel, multi-devises automatiques, OCR — phase ultérieure (cahier des charges §7.3).

---

## 7. Décisions à valider par la direction AVANT l'implémentation

| # | Décision | Options | Recommandation |
|---|---|---|---|
| **D1** | Accès aux fronts | **(A)** tout sur `qr.hpph.net` (`/gestion` + `/portail`) — 0 action externe, recommandé · (B) sous-domaines dédiés (`gestion.hpph.net`, `portail.hpph.net`) — DNS Cloudflare + certbot (actions externes, plus tard possible) | **A** (migration B possible sans réécriture) |
| **D2** | Comptes staff à créer (MVP) | Liste nominative : nom + e-mail + rôle (ADMIN / COMMERCIAL / OPERATIONS) — les identifiants seront remis hors canal (jamais dans le chat) | 1 ADMIN (la direction) + 1 COMMERCIAL + 1 OPERATIONS pour démarrer |
| **D3** | Notifications e-mail | (A) reporter (les demandes restent stockées, déjà démontré) · (B) configurer un palier gratuit (Brevo 300/j ou Resend 100/j) — nécessite la création d'un compte + SMTP | B si la direction souhaite les accusés immédiats ; sinon A |
| **D4** | Devise des devis/factures | USD seul / CDF seul / USD + CDF | **USD** par défaut (référence commerciale), CDF en supplément si demandé |
| **D5** | MFA staff | (A) dès le MVP · (B) phase durcissement | **B** (MVP d'abord : comptes nominatifs + verrouillage bruteforce + audit) |
| **D6** | Purge des données de test | 2 demandes de test existent (références `HPP-2026-0001` curl + ancienne). Autoriser la purge, ou les conserver en démo ? | Purger les entrées de test identifiées, conserver les demandes réelles |
| **D7** | Champs « à confirmer » dans l'app | Statut juridique (NIF/RCCM), adresse précise, conditions générales : champs laissés vides/« à confirmer » dans l'app | Confirmer progressivement (registre §14 du cahier des charges) |

---

## 8. Critères de réussite de l'implémentation (rappel du cahier des charges §16 appliqué à l'app)
1. Chaque fonctionnalité MVP du §7.2 opérationnelle et **réelle** (aucune simulation).
2. RBAC effectif (un COMMERCIAL ne peut pas gérer les utilisateurs ; un CLIENT ne voit que ses données).
3. Toute écriture persistée dans SQLite survive aux redéploiements.
4. PDF réellement générés et téléchargeables.
5. Suivi d'expédition « par étapes » modifiable par OPERATIONS et visible côté client.
6. Audit alimenté sur les actions sensibles.
7. Sauvegardes quotidiennes incluant base + documents, restauration testée.
8. Aucune régression sur la QR Experience (page publique, formulaire, tracking, SEO).
9. `/gestion` et `/portail` non indexés et protégés.
10. Aucun secret dans le code frontend.

---

*Ce document sera la référence d'implémentation. Toute évolution d'architecture pendant le développement sera tracée en annexe avec justification.*
