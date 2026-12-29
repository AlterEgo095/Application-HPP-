# BREAK_GLASS.md — Procédure d'accès ADMIN en cas de lockout (hpph.net)

> Scénarios couverts : perte du second facteur ADMIN, mot de passe ADMIN perdu, verrouillage total des sessions staff.

## 1. Principe

Le compte ADMIN est réinitialisé **directement en base SQLite** via SSH sur le VPS, hors application. Cette procédure exige :
- accès SSH `aenews@95.111.226.63` (détenu par la direction),
- aucune modification de code, aucune donnée métier altérée.

## 2. Scénario A — réinitialisation mot de passe ADMIN

```bash
ssh aenews@95.111.226.63
# 1. Générer un hash bcrypt (Node présent sur le VPS)
node -e "const b=require('/opt/HPP-APP/.next/standalone/node_modules/bcryptjs');console.log(b.hashSync('NouveauMotDePasse!2026',10))"
# 2. Réinitialiser + invalider toutes les sessions du compte
sqlite3 /opt/HPP-APP/db/custom.db "
UPDATE User SET passwordHash='<HASH>', tokenVersion=tokenVersion+1,
  totpSecret=NULL WHERE role='ADMIN';
DELETE FROM RefreshToken WHERE user_id=(SELECT id FROM User WHERE role='ADMIN');"
# 3. L'ADMIN se reconnecte → TOTP obligatoire reconfiguré à la 1re connexion (nouveau QR + codes de secours)
```

## 3. Scénario B — perte du TOTP ADMIN

L'étape 2 du scénario A met `totpSecret=NULL` : la prochaine connexion ADMIN repasse par l'enrôlement TOTP (QR + 6 codes de secours régénérés).

## 4. Scénario C — verrouillage global (anti-bruteforce déclenché)

Le rate-limit est **en mémoire** (1 process) : un `pm2 restart hpp-app` réinitialise les compteurs.
```bash
pm2 restart hpp-app   # compteurs rate-limiter remis à zéro
```
Si le lockout persiste (DB), vérifier `LoginAttempt` (si implémenté) et purger les lignes des 30 dernières minutes.

## 5. Scénario D — corruption de la base

Suivre BACKUP_PROCEDURE.md §3 (restauration complète < 30 min, dernier backup horaire).

## 6. Garde-fous

- Toute exécution de cette procédure DOIT être notée dans `docs/DECISIONS_LOG.md` (date, raison).
- La réinitialisation incrément `tokenVersion` → déconnecte tous les appareils : aucun accès résiduel.
- Après recovery : changer le mot de passe SSH si suspicion de compromission, et vérifier `AuditLog` (dernières 48 h).

## 7. Contacts

- Direction HPP : détentrice des accès SSH + dashboard Cloudflare (DNS).
- Développeur : maintient le RUNBOOK et les backups.

## 8. Enrôlement TOTP sans téléphone (ajouté le 2026-12-22)

> ⚠️ **Restreint au build corrigé** : l'inspection du bundle prod déployé
> (2026-12-22, chunk `/login`) a montré que le build ACTUEL ne peut pas
> afficher le panneau d'enrôlement (réponse `200 + ok:false + totpEnrollment`
> tombant dans la branche « succès »). La procédure §8 ne fonctionne donc
> qu'APRÈS le déploiement du build corrigé (Phase 7.5). En attendant,
> utiliser le script **v2** (§9) qui pré-enrôle le TOTP hors-ligne.

Si le téléphone n'est pas disponible au moment de l'enrôlement (1re connexion
après reset), **aucun téléphone n'est requis** — l'écran d'enrôlement du
`/login` affiche déjà tout ce qu'il faut (bandeau ambré) :

1. **Le secret TOTP en TEXTE** (bloc `code` copiable) et l'URI otpauth complet.
2. **Les 6 codes de secours** en clair (grille) — à sauvegarder immédiatement
   (papier/coffre) : ils ne seront plus jamais affichés.

Deux options de connexion sans scanner :
- **Option A (la plus simple)** : saisir un **code de secours** directement
  dans le champ TOTP (placeholder : « Code à 6 chiffres **ou code de
  secours** »). À répéter à chaque connexion jusqu'au téléphone réparé.
- **Option B** : application d'authentification de bureau — extension
  navigateur « Authenticator » (Edge/Chrome) ou WinAuth → « ajouter une clé
  manuellement » → coller le secret texte affiché à l'étape 1 → saisir le
  code à 6 chiffres généré.

⚠️ Si le secret et les codes sont perdus AVANT une connexion réussie, relancer
la procédure §2 (reset) : `totpSecret=NULL` → nouvel enrôlement à la suivante.

## 9. Script BREAK_GLASS automatisé (ajouté le 2026-12-22)

- `deploy-vps/admin-access-reset-prod-minimal-v2.sh` — **RECOMMANDÉ pour la
  prod actuelle** (schéma pré-7.5 + **pré-enrôlement TOTP hors-ligne**) :
  reset `admin@hpph.net` + création `admin-audit@hpph.net` (ADMIN), purge
  sessions, génération ET stockage d'une clé TOTP (base32) + 6 codes de
  secours (hashés sha256, format identique à l'app) par compte, 3 lignes
  d'audit SYSTEM, backup horodaté + sha256 avant/après, contrôle sceau QR,
  bloc `CREDENTIALS_PRINT_ONCE` en fin (mots de passe + clés + codes).
  Rendu nécessaire par le défaut d'affichage de l'écran d'enrôlement sur le
  build prod actuel (cf. §8) : la direction se connecte avec le nouveau mot
  de passe + UN code de secours dans le champ TOTP — aucun téléphone, aucun
  scan. Idempotent (ré-exécutable, régénère tout). Dry-run complet validé
  sur copie de la snapshot prod (2026-12-22 : 25 contrôles, roundtrip otplib,
  second run idempotent).
- `deploy-vps/admin-access-reset-prod-minimal.sh` — **⚠ NE PAS exécuter sur
  la prod avant redéploiement** (schéma prod actuel, pré-7.5) : il purge le
  TOTP sans le pré-enrôler → la 1re connexion repasserait par l'écran
  d'enrôlement, non affichable sur le build actuel (cf. §8) → compte
  verrouillé. Devient utilisable après le déploiement du build corrigé.
- `deploy-vps/admin-access-reset-prod.sh` — variante COMPLÈTE, exige la
  migration Phase 7.5 appliquée (preflight strict, abort sinon). À utiliser
  après le déploiement 7.5.

Dans les deux cas : exécution ON-VPS par la direction (`ssh aenews@95.111.226.63`),
jamais `bash -x`, transfert des identifiants puis suppression du log
(`rm ~/admin-reset-*.log`), entrée DECISIONS_LOG obligatoire (§6).
