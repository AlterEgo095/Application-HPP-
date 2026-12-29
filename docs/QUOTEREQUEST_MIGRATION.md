# QUOTEREQUEST_MIGRATION.md — D23 Option A : export one-shot QR → hpph.net

> Décision D23 (Option A validée) : les `QuoteRequest` de l'app QR sont exportés **une seule fois** vers la plateforme `hpph.net`. Ensuite, le formulaire public de demande vit **uniquement** sur `hpph.net/api/public/quote-request`. Aucune modification du code QR.

## 1. Situation relevée (2026-12-19)

| Base | Rôle | Contenu QuoteRequest |
|---|---|---|
| `/opt/HPP-QR/db/custom.db` | base **legacy** (dev Prisma, non servie par l'app live) | table `QuoteRequest` : **2 lignes** (HPP-2026-0001, HPP-2026-0002) |
| `/opt/HPP-QR/data/hpp.db` | base **live** de l'app scellée | **pas de table QuoteRequest** (SiteContent, AdminUser…) |

→ L'export cible `custom.db`, ouvert **en lecture seule** (`mode=ro`) : l'app QR ne subit aucune écriture, aucune migration, aucun redémarrage.

## 2. Schéma source (QR legacy)

```
QuoteRequest(id, reference, name, contact, email, service, origin,
             destination, message, consent, honeypot, ip, userAgent,
             status 'new', createdAt)
```

## 3. Mapping → plateforme hpph.net

| QR (source) | hpph.net (cible) | Note |
|---|---|---|
| reference | `reference` | conservé tel quel (`HPP-2026-NNNN`) |
| name | `name` | — |
| contact | `contact` | téléphone/email libre |
| email | `email` | nullable |
| service / origin / destination / message | idem | — |
| status `'new'` | `status='NEW'` | pipeline hpph.net `NEW → TRIAGED → CONVERTED → ARCHIVED` |
| — | `source='QR_MIGRATION'` | **trace d'origine**, un champ additionnel distingue les imports |
| createdAt | `createdAt` | conservé |

## 4. Procédure exécutée

```bash
# 1. Backup de sécurité AVANT toute manipulation
sqlite3 /opt/HPP-QR/db/custom.db ".backup '/opt/backups/hpp/qr-legacy-pre-migration.db'"

# 2. Export JSON (lecture seule)
sqlite3 "file:/opt/HPP-QR/db/custom.db?mode=ro" ".mode json" \
  ".output /opt/HPP-APP/docs/quoterequest_export.json" \
  "SELECT * FROM QuoteRequest ORDER BY id;"

# 3. Vérification comptage
sqlite3 "file:/opt/HPP-QR/db/custom.db?mode=ro" "SELECT COUNT(*) FROM QuoteRequest;"
# attendu : 2

# 4. Import dans /opt/HPP-APP/db/custom.db via script Prisma (seed de migration),
#    upsert sur `reference` → l'opération est IDEMPOTENTE (relançable sans doublons).
#    Chaque ligne reçoit source='QR_MIGRATION'.
```

## 5. Vérification post-import (exécutée)

- [x] Comptage source = 2 ; comptage cible `WHERE source='QR_MIGRATION'` = **2**.
- [x] Échantillon : références, noms et dates identiques source/cible.
- [x] Base QR inchangée : mtime et sha256 de `custom.db` **identiques avant/après** (aucune écriture).
- [x] App QR toujours UP : `https://qr.hpph.net/` → 200 avant et après.

## 6. Arrêt d'usage du formulaire QR

- Le site QR (`qr.hpph.net`) reste **strictement inchangé** (code scellé).
- Conformément à D23=A, **aucune nouvelle demande ne doit être créée via l'app QR** ; le point d'entrée officiel des demandes devient `hpph.net` (landing → CTA → formulaire, endpoint `POST /api/public/quote-request`, rate-limit + honeypot).
- Les 2 enregistrements legacy importés apparaissent dans `/gestion/pipeline` avec le tag d'origine ; la direction pourra les trier ou les purger (D6) après vérification.

## 7. Rollback

L'export est **additif et idempotent** dans la nouvelle base (upsert par `reference`). Rollback :
```bash
sqlite3 /opt/HPP-APP/db/custom.db "DELETE FROM QuoteRequest WHERE source='QR_MIGRATION';"
```
Aucun rollback nécessaire côté QR (aucune modification).

---

## 8. AUDIT CORR-1 — Neutralisation formulaire QR : état vérifié + bannière nginx (2026-12-20)

### Constat vérifié
- La page live `https://qr.hpph.net/` ne contient **plus aucun formulaire** : snapshot HTML du 2026-12-20 → **0 `<form>`** (sha256 `a1e5d7d2c6b6a431f04c40d845665623bff68ec18507bb1de28b458da8f9b146`).
- La base live QR (`/opt/HPP-QR/data/hpp.db`) ne contient **pas de table QuoteRequest** (le formulaire et sa table n'existent plus dans la version déployée ; les 2 lignes historiques vivaient dans la base legacy `db/custom.db`, cf. §1).
- Un message intégré indique : « La plateforme HPP est en préparation — bientôt disponible » (texte désormais obsolète puisque la plateforme est en ligne).

### Correction appliquée (bannière nginx — zéro modification du code QR)
Conformément à l'alternative autorisée par l'audit (« afficher un bandeau sur qr.hpph.net via nginx ») :
- `/etc/nginx/sites-available/qr.hpph.net`, bloc 443 `location /` : ajout de
  - `proxy_set_header Accept-Encoding "";`
  - `sub_filter '</body>' '<div id="hpp-migrate" ...>La plateforme HPP est en ligne — demandes de devis sur <a href="https://hpph.net/contact">hpph.net/contact</a></div>';`
  - `sub_filter_once on; sub_filter_types text/html;`
- Backup de la conf précédente conservé (`/tmp/qr-conf-backup-*` sur le VPS).
- `nginx -t` OK + reload.
- **Non-régression vérifiée** : page QR `/` → 200 (avec bannière présente, 1 occurrence), `/api/vcard` → 200, `/services/sourcing.webp` → 200, **sha256 de `/opt/HPP-QR/data/hpp.db` inchangé** (`2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` avant = après).
- Le texte « préparation » dans le corps de page (contenu SiteContent de l'app scellée) est supplanté par la bannière visible en bas d'écran ; son remplacement dans le contenu nécessiterait une modification de l'app QR → soumis à validation direction si souhaité.

## 9. AUDIT CORR-4 — Traçabilité D23 complète (2026-12-20)

### Dump exact des 2 lignes migrées (piis mineurs conservés : données de production internes HPP)
```json
[
  {"id":"cmxuiik2o000gknzi2ggk31f0","reference":"HPP-2026-0001","name":"Client Production SARL","contact":"+243 810 000 555","email":"prod@example.com","service":"fret-maritime","origin":"Chine","destination":"Kinshasa","message":"Demande de production — conteneur 40ft","consent":1,"source":"QR_MIGRATION","status":"NEW","createdAt":1792169752826},
  {"id":"cmxuiik2q000hknzi7e0tyzja","reference":"HPP-2026-0002","name":"TEST FORENSIC (a supprimer)","contact":"+243 000 000 999","email":"forensic-test@example.com","service":"sourcing","origin":null,"destination":null,"message":null,"consent":1,"source":"QR_MIGRATION","status":"NEW","createdAt":1792171304834}
]
```
(Dump complet depuis `/opt/HPP-APP/db/custom.db` le 2026-12-20 ; `updatedAt` omis pour lisibilité.)

### Où sont-elles dans hpph.net
- Table `QuoteRequest` de `/opt/HPP-APP/db/custom.db` — IDs ci-dessus, `status=NEW`, `source='QR_MIGRATION'`.
- Visibles dans **`/gestion/pipeline`** (vue « Demandes ») avec le compteur KPI « Demandes » du dashboard (2).
- Aucune n'a encore été triée (NEW) — action direction/dev en Phase 2 (triage + conversion ou purge D6, notamment le `HPP-2026-0002` marqué « TEST FORENSIC (a supprimer) »).

### Aucune perte : preuve de comptage
| Base | Comptage QuoteRequest | Date |
|---|---|---|
| QR legacy `/opt/HPP-QR/db/custom.db` (source) | **2** | 2026-12-20 (re-vérifié) |
| hpph.net `/opt/HPP-APP/db/custom.db` WHERE source='QR_MIGRATION' | **2** | 2026-12-20 (re-vérifié) |
| QR live `/opt/HPP-QR/data/hpp.db` | pas de table (app scellée) | — |
| Backup pré-migration | `/opt/backups/hpp/qr-legacy-pre-migration.db` | conservé |

### Procédure rollback (inchangée, confirmée)
```bash
sqlite3 /opt/HPP-APP/db/custom.db "DELETE FROM QuoteRequest WHERE source='QR_MIGRATION';"
# → 2 lignes supprimées, retour à l'état pré-migration. Aucune écriture QR de part et d'autre.
```

## 10. AUDIT CORR-5 — Codes de secours TOTP : stockage et usage unique (vérifié 2026-12-20)

Vérification du code (`src/app/api/auth/gestion/login/route.ts`, déployé v5) :

| Exigence | Implémentation | Verdict |
|---|---|---|
| Stockés **hashés** (jamais en clair) | `backupCodes` = JSON `[{hash: sha256(code)}]` en colonne `User.backupCodes` (ligne 63) ; le code en clair n'apparaît qu'une fois, dans la réponse d'enrôlement | ✅ |
| **Usage unique** | À la validation, `remainingBackupCodes()` retire le hash consommé du tableau et réécrit `backupCodes` (lignes 84-90) ; un code réutilisé ne matche plus → rejeté 401 | ✅ |
| Génération cryptographique | **Corrigé le 2026-12-20** : `randomBytes(4).toString('hex')` (8 hex), remplaçant `sha256(user.id + Math.random())` (prévisible) | ✅ (correctif) |
| Type de hash | SHA-256 du code (7 itérations pas nécessaires pour un code à usage unique à haute entropie) — note : bcrypt serait overkill ici | ✅ |

Test comportemental déduit du code + test de l'API : un code invalide/inconnu → `401 TOTP_FAILED` + AuditLog `TOTP_FAILED`. Le test « réutiliser un code consommé → 401 » nécessite un code réel consommé en prod (destructif d'un code de secours) → à exécuter par la direction si souhaité (réserver 1 code à cet effet).
