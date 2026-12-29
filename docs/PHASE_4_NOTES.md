# PHASE 4 NOTES — Expéditions + Documents + Scan

> Généré le 2026-12-20 (17:00–18:25 UTC). Référentiel : PROMPT Phase 4 + docs/PHASE_4_PLAN.md.
> Plan validé par la direction via le cadrage « ESSENTIEL » (livraison application).

---

## ✅ Livré

### 4.1 Schéma (migration additive, sans perte)
| Modèle | Ajouts |
|---|---|
| `Shipment` | carrier, trackingNumber, weight, dimensions, description, collectedAt, deliveredAt, cancelledAt, cancelledBy, cancelReason, createdBy + index status/clientId/orderId |
| `ShipmentEvent` | location, isPublic (default true) + index shipmentId/createdAt |
| `Document` | orderId, invoiceId, claimId, archivedAt (soft delete) |

- **Prod** : backup `custom-pre-phase4-20261220-*.db` → migration SQL additive (17 colonnes + 5 index) → **données intactes** (Shipment 2, Client 5, User 8, QuoteRequest 2).
- Local dev + test DB : `prisma db push`.

### 4.2 Service expéditions — `src/lib/hpp-shipment-service.ts`
- `SHIPMENT_TRANSITIONS` : COLLECTED→IN_TRANSIT|CANCELLED ; IN_TRANSIT→CUSTOMS|DELIVERED|CANCELLED ; CUSTOMS→DELIVERED|IN_TRANSIT ; DELIVERED/CANCELLED terminaux. Raccourci → 400 INVALID_TRANSITION.
- `createShipment` : transaction (séquence EXP-YYYY-NNNN + trackingId TRK-16hex unique + event initial COLLECTED) + audit CREATE.
- `transitionShipment` : dates de borne (collectedAt/deliveredAt/cancelled*) + event horodaté avec lieu + visibilité portail + audit STATUS.
- `addShipmentEvent` (NOTE, interne/publique), `cancelShipment` (raison obligatoire), `exportShipmentsCsv` (échappement CSV).

### 4.3 Service documents — `src/lib/hpp-document-service.ts`
- **Magic bytes** (jamais Content-Type) : PDF/JPEG/PNG/WEBP autorisés ; MZ (exe Windows), ELF, ZIP → 400 INVALID_MIME.
- **Tailles** : PDF 10 Mo, image 5 Mo → 413 FILE_TOO_LARGE ; vide → 400 EMPTY_FILE.
- **Path** : `uploads/<clientId>/<docType>/<uuid>.<ext>` — nom original JAMAIS dans le path (interdit 8) ; `resolveUnderRoot` → path traversal 400 PATH_TRAVERSAL.
- **ClamAV** : `scanWithClamAV` (clamscan, timeout 30 s) — infecté → suppression fichier + 400 FILE_INFECTED.
- Download streamé (`X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`), `downloadFilename` sanitizé.
- Soft delete `archiveDocument` (archivedAt + audit DELETE soft).

### 4.4 API (~12 endpoints)
| Staff | Portail |
|---|---|
| GET/POST `/api/gestion/shipments` (filtres statut/client/recherche, pagination) | GET `/api/portail/shipments` (déjà existant) |
| GET/PATCH `/api/gestion/shipments/[id]` (detail + events + docs + noms acteurs) | GET `/api/portail/shipments/[id]` — **events `isPublic` uniquement** + docs non-internes/non-archivés |
| POST `.../[id]/transition` · `.../[id]/event` · `.../[id]/cancel` | GET `/api/portail/documents` (scoped, isInternal=false, archivedAt=null) |
| GET `.../export` (CSV, rate limit 1/min, audit SHIPMENT_EXPORT) | GET `/api/portail/documents/[id]/download` — **audit PORTAL_DOC_ACCESS / SCOPE_VIOLATION** |
| GET `/api/gestion/scan/[reference]` (trackingId | number | trackingNumber) → fiche | |
| GET/POST `/api/gestion/documents` (multipart, validation client/shipment) | |
| GET/PATCH/DELETE `/api/gestion/documents/[id]` (+ `/download`) | |

### 4.5 UI staff (mobile-first)
- `gestion/shipments` : recherche (debounce), filtres statut, pagination, export CSV, CTA flottant.
- `gestion/shipments/new` : wizard 3 étapes (client → trajet/mode → transporteur/poids/récap).
- `gestion/shipments/[id]` : en-tête (tracking, transporteur, poids…), **ShipmentTimeline** (icônes par statut, badge 🔒 Interne), ShipmentTransitionSheet (statut cible filtré par la machine à états + note + lieu + visibilité), DocumentUploader + DocumentRow.
- `gestion/scan` : **CameraScanner** (getUserMedia + BarcodeDetector natif, fallback jsQR dynamique — chunk séparé) → résolution API → ouverture fiche < 1 s ; saisie manuelle conservée.
- `gestion/documents` : filtres par type, upload (caméra/galerie/preview), archive.
- Menu « Plus » : lien Documents ajouté.

### 4.6 UI portail
- `portail/documents` : branché sur l'API réelle (liste + téléchargement audit).
- `portail/shipments/[id]` : documents téléchargeables (inline) ; progression + historique déjà en place (events publics uniquement garantis côté API).

### 4.7 ClamAV VPS
- `clamav 1.5.5` installé, définitions du jour, **EICAR testé : FOUND** ; freshclam daemon actif + cron quotidien 04:00.
- Comportement : fichier infecté → 400 FILE_INFECTED + suppression du fichier écrit.

---

## 🧪 Tests

### Vitest — 17 fichiers, **291/291** (0 régression)
- `shipments.test.ts` (24) : machine à états (valides/invalides/terminaux), trackingId (format + 200 tirages uniques), création séquentielle sans trou, 404/400/413, annulation (raison obligatoire, cancelledAt/By/Reason, terminal), events internes, audit STATUS, CSV + échappement, isolation B↔A.
- `documents.test.ts` (13) : magic bytes (PDF/JPEG/PNG/WEBP/MZ/ELF/ZIP/octet), .exe renommé .pdf → 400, tailles 413 (PDF 10 Mo / image 5 Mo), path traversal 400, sanitizeTitle (path + contrôles), downloadFilename, soft delete + portail where, isInternal jamais exposé, cross-client = 0 doc, fichier réellement écrit/lisible.
- Suites sécurité COR-B inchangées (92) : auth 96.3%, rbac 100%.

### E2E golden path (dev local, sessions réelles) — **10/10**
1. Création → `EXP-2026-0002` + `TRK-DD84E62478D9B042` ✅
2. COLLECTED→IN_TRANSIT→CUSTOMS→DELIVERED ; raccourci DELIVERED depuis COLLECTED → 400 ✅
3. Event interne isPublic=false créé ✅
4. Upload BL PDF → magic bytes OK, path UUID sans nom original ✅
5. `.exe` renommé `.pdf` → **400** ✅
6. Download staff 200 ✅
7. Portail : 4 events **publics** visibles, l'event interne ABSENT, 1 doc ✅
8. Client → shipment d'un autre client → **403** ✅
9. Portail documents : liste + download 200 ✅
10. Export CSV (en-tête + lignes) ✅

---

## 📊 Métriques
- Bundle prod tarball : 58.5 MB (sha256 `ff8e96cc…d45c385`), 79 chunks statiques, build TypeScript strict OK.
- Latences : scan → fiche = 1 GET API + navigation (< 1 s cible respectée en local) ; upload = magic bytes + clamscan (1-3 s).
- Build time : ~23 s compile + 42 pages statiques.

## 🔒 Sécurité (vérifiée E2E)
- Isolation client : ✅ (403 cross-client + audit SCOPE_VIOLATION)
- withClientScope sur tous les endpoints portail : ✅
- Events `isPublic=false` jamais exposés portail : ✅
- Documents `isInternal`/`archivedAt` jamais exposés portail : ✅
- Magic bytes + UUID + path traversal : ✅
- ClamAV : ✅ (EICAR FOUND)
- Audit : CREATE/STATUS/NOTE/UPDATE/DELETE/DOC_UPLOAD/DOC_DOWNLOAD/PORTAL_DOC_ACCESS/SCAN_MISS/SHIPMENT_EXPORT

## 🔒 Scellé QR
- `pm2 hpp-qr` : **0 restart**, uptime 7D
- sha256 `/opt/HPP-QR/data/hpp.db` : `20232949…16a3f6f3` inchangé
- qr.hpph.net : 200

## 🚀 Déploiement prod (18:18 UTC)
1. Backup DB (`custom-pre-phase4-*.db`) → migration SQL additive → données intactes
2. Build strict (`HPP_DIST_DIR=.next-prod-local next build`) → tarball sha256 vérifié → swap standalone (backup `standalone-phase4-bak-20261220-181805`) → `pm2 restart hpp-app`
3. Smoke origin : pages protégées 307 (middleware), APIs 401 sans session, quote-request 200 + réf distincte (non-régression COR-C), purge ligne de test + audit CLEANUP
4. Smoke public Cloudflare : /login 200, /services 200
5. Rollback prêt : tarball + backup standalone-phase4-bak-20261220-181805 + backups DB

## ⏳ Reportés (accord cadrage ESSENTIEL)
- Offline IndexedDB (queue transitions) — sous-phase 4.9 optionnelle
- Playwright 8 scénarios automatisés — Phase 7 Monitoring
- Devices réels (iPhone/Android scan) — à documenter par la direction
- Lighthouse — Phase 7
