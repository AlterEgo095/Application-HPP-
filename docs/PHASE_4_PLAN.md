# PHASE 4 PLAN — Expéditions + Documents + Scan

> Généré le 2026-12-20 (Phase 3 Final GO). Format court 1 page — sous-phases + estimation + risques.

## Sous-phases

| # | Sous-phase | Contenu | Estimation | Dépendances |
|---|---|---|---|---|
| 4.1 | Schéma + service expéditions | Shipment + (carrier, trackingNumber, weight, dimensions, description, dates transitions, createdBy) ; ShipmentEvent + (location, isPublic) ; `hpp-shipment-service.ts` (création EXP-YYYY-NNNN + trackingId, machine à états COLLECTED→IN_TRANSIT→CUSTOMS→DELIVERED + CANCELLED, events, CSV) | 0.5 j | Migration additive (tables vides + 2 lignes existantes préservées) |
| 4.2 | API staff shipments (~8 endpoints) | GET liste enrichie (filtres/pagination), POST création, [id] GET/PATCH, transition, event, cancel, export CSV, scan/[reference] | 0.5 j | 4.1 |
| 4.3 | Service + API documents | `hpp-document-service.ts` : upload multipart (magic bytes `file-type`, taille max PDF 10 Mo / image 5 Mo, UUID, path `uploads/<clientId>/<docType>/<uuid>.<ext>`, ClamAV), download stream + audit, PATCH (docType/isPublic), DELETE soft (archivedAt) ; gestion/documents CRUD + [id]/download | 1 j | — |
| 4.4 | API portail | portail/documents (liste scoped) + [id]/download (isPublic only + audit PORTAL_DOC_ACCESS) ; portail/shipments déjà OK | 0.25 j | 4.3 |
| 4.5 | UI staff | wizard `shipments/new`, détail `shipments/[id]` (Timeline + transitions + documents), `documents` (liste + BottomSheet upload caméra/galerie), `scan` (CameraScanner getUserMedia + BarcodeDetector/jsQR → < 1 s), upgrade liste shipments (filtres + export) | 1.5 j | 4.2/4.3 |
| 4.6 | UI portail | `portail/shipments/[id]` timeline publique, `portail/documents` branché API | 0.5 j | 4.4 |
| 4.7 | ClamAV VPS | `apt install clamav` + `freshclam` (daily), intégration upload (infecté → 400 + suppression), fallback sans daemon | 0.25 j | accès VPS |
| 4.8 | Tests + déploy | Vitest transitions/documents/offline ≥80% + isolation E2E (A↔B 403), tarball, migration SQL additive, PM2 restart, smoke, QR seal | 0.75 j | tout |

**Total estimé : ~5.25 jours agent.** Offline/IndexedDB reporté à un sous-phase 4.9 optionnel (le cache liste existe : hpp-offline-cache.ts) — validation direction.

## Risques

| Risque | Mitigation |
|---|---|
| Shipment contient 2 lignes réelles → migration additive ALTER uniquement, backup préalable + sha256 avant/après | Backup `custom-pre-phase4-*.db` + smoke |
| ClamAV indisponible / DB virus pas à jour → upload bloqué | Fallback : si clamscan absent → log WARN + upload autorisé (journalisé) ; freshclam en cron |
| `file-type` ESM-only sous Vitest/Next | Import dynamique ou parser magic bytes maison (PDF %PDF-, JPEG FFD8, PNG 89504E47, WEBP) — zéro dépendance native |
| BarcodeDetector absent (Safari/Firefox) | Détection feature → fallback jsQR (~7 KB gzip) chargé dynamiquement |
| Bundle budget 200 KB | jsQR en chunk séparé dynamique ; scanner uniquement sur /gestion/scan |
| Cross-client leak | `withClientScope` partout sur portail + tests E2E isolation (A→B 403) + audit SCOPE_VIOLATION |

## Interdits rappelés (verrouillés dès 4.3)
Upload statique nginx (❌), nom original dans le path (❌), document `isInternal` visible portail (❌), téléchargement sans audit (❌).

## Critères de fin
- 3 POST quote-request → 3 refs distinctes (régression COR-C) toujours vert
- Vitest ≥80% sur `hpp-shipment-service` + `hpp-document-service`
- Scan QR : référence → fiche ouverte (testable manuellement mobile)
- Upload `.exe` renommé `.pdf` → 400 ; fichier > taille max → 413
- Isolation : client A → shipment/document B → 403 + audit
- QR seal : sha256 inchangé, 0 restart
