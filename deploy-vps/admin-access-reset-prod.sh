#!/usr/bin/env bash
# =============================================================================
# admin-access-reset-prod.sh — BREAK_GLASS.md §2/§3 (scénarios A+B) — replay PROD
# =============================================================================
# À exécuter ON-VPS par la direction (aenews@95.111.226.63 — SSH détenu par la
# direction, cf. BREAK_GLASS §7). Replay PROD de scripts/admin-access-reset.ts
# (exécuté sur l'instance LOCALE le 2026-12-21 — DECISIONS_LOG D-P7.5-ADMIN-ACCESS).
#
# Ce script ne contient AUCUN secret : les 2 mots de passe sont générés à
# l'EXÉCUTION (node crypto), vivent uniquement dans les variables de shell de
# CE run et ne sont imprimés qu'UNE SEULE fois, en FIN de sortie (bloc
# CREDENTIALS_PRINT_ONCE). Aucune valeur de mot de passe n'est écrite en DB,
# dans l'AuditLog, ni dans un fichier.
#
# USAGE (sur le VPS) :
#   bash admin-access-reset-prod.sh 2>&1 | tee ~/admin-reset-$(date +%F-%H%M).log
#   → transférer les 2 identifiants à la direction (canal sûr), puis
#     SUPPRIMER le log : rm ~/admin-reset-*.log   (ou shred -u)
#
# ⚠ NE JAMAIS exécuter avec `bash -x` / `set -x` : la trace exposerait les
#   mots de passe et les hash dans le log. Ce script ne positionne jamais -x.
#
# Étapes :
#   [0/6] Preflight : fichiers/outils/colonnes requis + backup horodaté + sha256 DB avant
#   [1/6] Génération 2 mots de passe indépendants (20 car. base64url, 4 classes,
#         sans -_ en tête/queue) + hash bcryptjs cost 10 (bcryptjs du standalone)
#   [2/6] sqlite3 : UPDATE admin@hpph.net (passwordHash, tokenVersion+1, TOTP/codes/
#         lastLogin purgés, réactivation) + purge RefreshToken/WebAuthnCredential ;
#         admin-audit@hpph.net : SELECT d'abord (WARN si existe déjà) puis INSERT ou UPDATE
#   [3/6] 3 lignes AuditLog (actorRole=SYSTEM ; meta JSON SANS mot de passe)
#   [4/6] Vérifications : états des 2 comptes, sessions résiduelles, sanity bcrypt
#         compareSync (via node), sha256 DB après
#   [5/6] Sceau QR : sha256/md5 des fichiers statiques + pm2 hpp-qr restarts == 0
#         (lecture seule — aucune modification)
#   [6/6] Rappels (BREAK_GLASS §6) + CREDENTIALS_PRINT_ONCE (dernier bloc)
#
# Surcharges pour TEST HORS-VPS uniquement (sinon ne rien définir — défauts PROD) :
#   HPP_DB, HPP_BCRYPTJS_DIR, HPP_BACKUP_DIR, HPP_QR_PUBLIC
# =============================================================================

set -euo pipefail
# (volontairement SANS set -x — voir avertissement en tête)

DB="${HPP_DB:-/opt/HPP-APP/db/custom.db}"
APP_STANDALONE="/opt/HPP-APP/.next/standalone"
BCRYPTJS="${HPP_BCRYPTJS_DIR:-${APP_STANDALONE}/node_modules/bcryptjs}"
BACKUP_DIR="${HPP_BACKUP_DIR:-/opt/HPP-APP/backups}"
QR_PUBLIC="${HPP_QR_PUBLIC:-/opt/HPP-QR/.next/standalone/public/qr}"

ADMIN_EMAIL="admin@hpph.net"
AUDIT_EMAIL="admin-audit@hpph.net"
# Format DateTime Prisma/SQLite : INTEGER epoch-ms (vérifié sur la base réelle
# — Prisma écrit typeof(createdAt)=='integer' ; NE PAS insérer de TEXT ISO).
NOW_MS="(strftime('%s','now')*1000)"

trap 'echo "!!! ERREUR (ligne $LINENO) — ABANDON. Vérifier le backup ${BACKUP_DIR}/custom.db.pre-admin-reset.* avant toute nouvelle tentative." >&2' ERR

echo "=== BREAK_GLASS replay PROD — accès ADMIN direction (hpph.net) ==="
echo "Base cible : ${DB}"

# -----------------------------------------------------------------------------
# [0/6] PREFLIGHT — fichiers, outils, schéma, backup
# -----------------------------------------------------------------------------
echo "[ÉTAPE 0/6] Preflight — fichiers, outils, schéma, backup"

if [ ! -f "${DB}" ]; then
  echo "ERREUR: base absente : ${DB}" >&2
  exit 1
fi
if [ ! -w "${DB}" ] || [ ! -w "$(dirname "${DB}")" ]; then
  echo "ERREUR: ${DB} non accessible en écriture (relancer avec l'utilisateur adéquat ou corriger les perms)." >&2
  exit 1
fi
if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "ERREUR: sqlite3 introuvable (apt install sqlite3)." >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "ERREUR: node introuvable." >&2
  exit 1
fi
if [ ! -d "${BCRYPTJS}" ]; then
  echo "ERREUR: bcryptjs introuvable : ${BCRYPTJS}" >&2
  exit 1
fi

echo "Outils : $(node --version) | sqlite3 $(sqlite3 --version | cut -d' ' -f1)"

# Cohérence : la base visée doit être celle du DATABASE_URL de l'app (chemin seul affiché).
ENVF="/opt/HPP-APP/.env"
if [ -f "${ENVF}" ]; then
  DBURL_LINE="$(grep -E '^DATABASE_URL=' "${ENVF}" | head -n1 || true)"
  DB_PATH_IN_ENV="$(printf '%s' "${DBURL_LINE}" | sed -E 's|^DATABASE_URL=file:([^?]*).*|\1|' || true)"
  if [ -n "${DB_PATH_IN_ENV}" ] && [ "${DB_PATH_IN_ENV}" != "${DBURL_LINE}" ]; then
    echo "DATABASE_URL (app) → file:${DB_PATH_IN_ENV}"
    if [ "${DB_PATH_IN_ENV}" != "${DB}" ]; then
      echo "  [WARN] la base ciblée par l'app diffère de ${DB} — vérifier avant de continuer."
    fi
  fi
fi

# Colonnes requises (migration Phase 7.5 appliquée sur la prod ?) — abort sinon.
USER_COLS="$(sqlite3 "${DB}" 'PRAGMA table_info(User);' | cut -d'|' -f2 | tr '\n' ' ')"
for c in passwordHash tokenVersion totpSecret backupCodes isActive deactivatedAt \
         deactivatedBy deactivationReason lastLoginAt lastLoginIp updatedAt; do
  case " ${USER_COLS} " in
    *" ${c} "*) : ;;
    *) echo "ERREUR: colonne '${c}' absente de User — appliquer d'abord la migration Phase 7.5 sur la prod. ABANDON." >&2
       exit 1 ;;
  esac
done

AUDIT_COLS="$(sqlite3 "${DB}" 'PRAGMA table_info(AuditLog);' | cut -d'|' -f2 | tr '\n' ' ')"
for c in id actorId actorRole action entity entityId meta ip createdAt; do
  case " ${AUDIT_COLS} " in
    *" ${c} "*) : ;;
    *) echo "ERREUR: colonne '${c}' absente de AuditLog — vérifier le schéma prod. ABANDON." >&2
       exit 1 ;;
  esac
done
HAS_WEBAUTHN="$(sqlite3 "${DB}" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='WebAuthnCredential';")"

echo "--- .schema AuditLog (référence, pour le procès-verbal) ---"
sqlite3 "${DB}" '.schema AuditLog' | head -n 12

echo "--- État AVANT ---"
sqlite3 "${DB}" "SELECT email || ' | role=' || role || ' | isActive=' || isActive \
  || ' | tokenVersion=' || tokenVersion \
  || ' | totpSecret=' || CASE WHEN totpSecret IS NULL THEN 'null' ELSE 'SET' END \
  || ' | backupCodes=' || CASE WHEN backupCodes IS NULL THEN 'null' ELSE 'SET' END \
  || ' | lastLoginAt=' || COALESCE(lastLoginAt,'null') \
  FROM User WHERE email IN ('${ADMIN_EMAIL}','${AUDIT_EMAIL}') ORDER BY email;"

ADMIN_ID="$(sqlite3 "${DB}" "SELECT id FROM User WHERE email='${ADMIN_EMAIL}' AND role='ADMIN';")"
if [ -z "${ADMIN_ID}" ]; then
  echo "ERREUR: ${ADMIN_EMAIL} (role ADMIN) introuvable sur la prod — le runbook ne crée pas le compte principal. ABANDON." >&2
  exit 1
fi
echo "ADMIN principal trouvé : id=${ADMIN_ID}"

# Backup horodaté : copie brute rapide + snapshot cohérent via l'API .backup
# (tolère l'app en marche / WAL). mkdir -p backups d'abord.
TS="$(date +%Y%m%d-%H%M%S)"
BAK_CP="${BACKUP_DIR}/custom.db.pre-admin-reset.${TS}"
mkdir -p "${BACKUP_DIR}"
echo "sha256 DB AVANT opérations :"
sha256sum "${DB}"
cp "${DB}" "${BAK_CP}"
sqlite3 "${DB}" ".backup '${BAK_CP}.snapshot'"
echo "Backups créés :"
ls -l "${BAK_CP}"* || ls -l "${BAK_CP}"
sha256sum "${BAK_CP}" "${BAK_CP}.snapshot"

# -----------------------------------------------------------------------------
# [1/6] GÉNÉRATION DES MOTS DE PASSE + HASH BCRYPT (cost 10)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 1/6] Génération des mots de passe + hash bcryptjs (cost 10)"

# 20 chars base64url, 4 classes garanties (maj/min/chiffre/[-_]), sans -_ en
# tête/queue (compat logins/README). Identique à genPass() de
# scripts/admin-access-reset.ts.
gen_password() {
  node -e '
    const { randomBytes } = require("crypto");
    for (;;) {
      const p = randomBytes(32).toString("base64url").slice(0, 20);
      const ok = /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p) && /[-_]/.test(p)
        && !/^[-_]/.test(p) && !/[-_]$/.test(p);
      if (ok) { process.stdout.write(p); break; }
    }
  '
}

# Hash bcryptjs cost 10 — le mot de passe passe par STDIN (jamais en argv :
# `ps` exposerait argv aux processus locaux, pas stdin).
hash_password() {
  node -e '
    const b = require(process.argv[1]);
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => { s += d; });
    process.stdin.on("end", () => process.stdout.write(b.hashSync(s.trim(), 10)));
  ' "${BCRYPTJS}"
}

P1="$(gen_password)"
P2="$(gen_password)"
while [ "${P2}" = "${P1}" ]; do P2="$(gen_password)"; done
if [ "${#P1}" -ne 20 ] || [ "${#P2}" -ne 20 ]; then
  echo "ERREUR: longueur de mot de passe inattendue. ABANDON." >&2
  exit 1
fi
if [ "${P1}" = "${P2}" ]; then
  echo "ERREUR: mots de passe identiques. ABANDON." >&2
  exit 1
fi

P1_HASH="$(printf '%s' "${P1}" | hash_password)"
P2_HASH="$(printf '%s' "${P2}" | hash_password)"
if ! printf '%s' "${P1_HASH}" | grep -qE '^\$2[abmy]\$10\$[./A-Za-z0-9]{53}$'; then
  echo "ERREUR: hash p1 au format inattendu. ABANDON." >&2
  exit 1
fi
if ! printf '%s' "${P2_HASH}" | grep -qE '^\$2[abmy]\$10\$[./A-Za-z0-9]{53}$'; then
  echo "ERREUR: hash p2 au format inattendu. ABANDON." >&2
  exit 1
fi
echo "OK: p1 (${#P1} car., 4 classes), p2 (${#P2} car., 4 classes), distincts — hash bcrypt cost 10 validés"

# -----------------------------------------------------------------------------
# [2/6] MISE À JOUR DES COMPTES (sqlite3 CLI — better-sqlite3 absent du VPS)
# -----------------------------------------------------------------------------
# Le hash bcrypt est injecté via here-doc : l'expansion bash est à passage
# unique, la VALEUR de ${P1_HASH} (contenant des '$') n'est jamais ré-scannée.
# Jamais de set -x : le here-doc ne passe donc dans aucun log.
echo "[ÉTAPE 2/6] Mise à jour des comptes (sqlite3 — ${DB})"

# --- admin@hpph.net : reset mot de passe + invalidation globale des sessions ---
UPD_OUT="$(sqlite3 "${DB}" <<SQL
.timeout 8000
UPDATE User SET
  passwordHash='${P1_HASH}',
  tokenVersion=tokenVersion+1,
  totpSecret=NULL,
  backupCodes=NULL,
  lastLoginAt=NULL,
  lastLoginIp=NULL,
  isActive=1,
  deactivatedAt=NULL,
  deactivatedBy=NULL,
  deactivationReason=NULL,
  updatedAt=${NOW_MS}
WHERE email='${ADMIN_EMAIL}' AND role='ADMIN';
SELECT 'rows_updated=' || changes();
DELETE FROM RefreshToken WHERE userId='${ADMIN_ID}';
SQL
)"
if [ "${UPD_OUT}" != "rows_updated=1" ]; then
  echo "ERREUR: UPDATE ${ADMIN_EMAIL} — 0 ligne affectée (email/role inattendus). ABANDON." >&2
  exit 1
fi
if [ "${HAS_WEBAUTHN}" != "0" ]; then
  WA_OUT="$(sqlite3 "${DB}" <<SQL
.timeout 8000
DELETE FROM WebAuthnCredential WHERE userId='${ADMIN_ID}';
SELECT 'webauthn_deleted=' || changes();
SQL
)"
  echo "WebAuthnCredential purgées (admin) : ${WA_OUT#webauthn_deleted=}"
else
  echo "(table WebAuthnCredential absente sur cette base — purge biométrie ignorée)"
fi
echo "OK: ${ADMIN_EMAIL} réinitialisé (passwordHash remplacé, tokenVersion+1, TOTP/codes/lastLogin purgés, compte réactivé, sessions invalidées)"

TV_AFTER="$(sqlite3 "${DB}" "SELECT tokenVersion FROM User WHERE email='${ADMIN_EMAIL}';")"

# --- admin-audit@hpph.net : SELECT d'abord (WARN si existe déjà), INSERT ou UPDATE ---
AUDIT_EXISTS="$(sqlite3 "${DB}" "SELECT COUNT(*) FROM User WHERE email='${AUDIT_EMAIL}';")"
AUDIT_ID="$(sqlite3 "${DB}" "SELECT id FROM User WHERE email='${AUDIT_EMAIL}';")"
AUDIT_MODE="created"
if [ "${AUDIT_EXISTS}" != "0" ]; then
  echo "[WARN] ${AUDIT_EMAIL} existe déjà (id=${AUDIT_ID}) — UPDATE en place (tokenVersion+1), pas de création."
  AUDIT_MODE="reset"
  UPD_B_OUT="$(sqlite3 "${DB}" <<SQL
.timeout 8000
UPDATE User SET
  passwordHash='${P2_HASH}',
  tokenVersion=tokenVersion+1,
  totpSecret=NULL,
  backupCodes=NULL,
  isActive=1,
  updatedAt=${NOW_MS}
WHERE email='${AUDIT_EMAIL}' AND role='ADMIN';
SELECT 'rows_updated=' || changes();
SQL
)"
  if [ "${UPD_B_OUT}" != "rows_updated=1" ]; then
    echo "ERREUR: UPDATE ${AUDIT_EMAIL} — 0 ligne affectée (role non-ADMIN ?). ABANDON." >&2
    exit 1
  fi
else
  # id « cuid-like » : lower(hex(randomblob(12))) = 24 hex, unicité vérifiée avant INSERT.
  AUDIT_ID="$(sqlite3 "${DB}" "SELECT lower(hex(randomblob(12)));")"
  while [ "$(sqlite3 "${DB}" "SELECT COUNT(*) FROM User WHERE id='${AUDIT_ID}';")" != "0" ]; do
    AUDIT_ID="$(sqlite3 "${DB}" "SELECT lower(hex(randomblob(12)));")"
  done
  INS_OUT="$(sqlite3 "${DB}" <<SQL
.timeout 8000
INSERT INTO User (id, email, passwordHash, name, role, tokenVersion, totpSecret,
                  backupCodes, isActive, createdAt, updatedAt)
VALUES ('${AUDIT_ID}', '${AUDIT_EMAIL}', '${P2_HASH}', 'Direction HPP — Audit', 'ADMIN',
        0, NULL, NULL, 1, ${NOW_MS}, ${NOW_MS});
SELECT 'rows_inserted=' || changes();
SQL
)"
  if [ "${INS_OUT}" != "rows_inserted=1" ]; then
    echo "ERREUR: INSERT ${AUDIT_EMAIL} a échoué. ABANDON." >&2
    exit 1
  fi
fi
# Sessions du compte de secours purgées (miroir scripts/admin-access-reset.ts).
sqlite3 "${DB}" ".timeout 8000" "DELETE FROM RefreshToken WHERE userId='${AUDIT_ID}';"
echo "OK: ${AUDIT_EMAIL} ${AUDIT_MODE} (role=ADMIN, isActive=1, totpSecret/backupCodes=NULL, sessions purgées, id=${AUDIT_ID})"

# -----------------------------------------------------------------------------
# [3/6] JOURNAL D'AUDIT — 3 lignes, actorRole='SYSTEM', meta SANS mot de passe
# -----------------------------------------------------------------------------
echo "[ÉTAPE 3/6] Journal d'audit (ADMIN_PASSWORD_RESET, ADMIN_TOTP_RESET, ADMIN_CREATED)"
sqlite3 "${DB}" <<SQL
.timeout 8000
INSERT INTO AuditLog (id, actorId, actorRole, action, entity, entityId, meta, ip, createdAt) VALUES
  (lower(hex(randomblob(12))), NULL, 'SYSTEM', 'ADMIN_PASSWORD_RESET', 'USER', '${ADMIN_ID}',
   '{"reason":"Direction audit access - replay PROD (deploy-vps/admin-access-reset-prod.sh)","tokenVersion":${TV_AFTER}}',
   NULL, ${NOW_MS});
INSERT INTO AuditLog (id, actorId, actorRole, action, entity, entityId, meta, ip, createdAt) VALUES
  (lower(hex(randomblob(12))), NULL, 'SYSTEM', 'ADMIN_TOTP_RESET', 'USER', '${ADMIN_ID}',
   '{"reason":"Direction audit access - enrollement differé a la 1re connexion"}',
   NULL, ${NOW_MS});
INSERT INTO AuditLog (id, actorId, actorRole, action, entity, entityId, meta, ip, createdAt) VALUES
  (lower(hex(randomblob(12))), NULL, 'SYSTEM', 'ADMIN_CREATED', 'USER', '${AUDIT_ID}',
   '{"role":"ADMIN","mode":"${AUDIT_MODE}","reason":"Direction audit access - compte de secours"}',
   NULL, ${NOW_MS});
SQL
echo "OK: 3 entrées AuditLog écrites (aucune valeur de mot de passe dans meta)"

# -----------------------------------------------------------------------------
# [4/6] VÉRIFICATIONS (lecture seule)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 4/6] Vérifications (lecture seule)"
echo "--- État APRÈS ---"
sqlite3 "${DB}" "SELECT email || ' | role=' || role || ' | isActive=' || isActive \
  || ' | tokenVersion=' || tokenVersion \
  || ' | pwHashLen=' || length(passwordHash) \
  || ' | totpSecret=' || CASE WHEN totpSecret IS NULL THEN 'null' ELSE 'SET' END \
  || ' | backupCodes=' || CASE WHEN backupCodes IS NULL THEN 'null' ELSE 'SET' END \
  || ' | lastLoginAt=' || COALESCE(lastLoginAt,'null') \
  || ' | lastLoginIp=' || COALESCE(lastLoginIp,'null') \
  || ' | deactivatedAt=' || COALESCE(deactivatedAt,'null') \
  FROM User WHERE email IN ('${ADMIN_EMAIL}','${AUDIT_EMAIL}') ORDER BY email;"

echo "--- Sessions résiduelles (attendu : refresh admin=0, audit=0) ---"
if [ "${HAS_WEBAUTHN}" != "0" ]; then
  sqlite3 "${DB}" "SELECT 'RefreshToken admin=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${ADMIN_ID}') \
    || ' | RefreshToken audit=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${AUDIT_ID}') \
    || ' | WebAuthn admin=' || (SELECT COUNT(*) FROM WebAuthnCredential WHERE userId='${ADMIN_ID}');"
else
  sqlite3 "${DB}" "SELECT 'RefreshToken admin=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${ADMIN_ID}') \
    || ' | RefreshToken audit=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${AUDIT_ID}');"
fi

echo "--- AuditLog : comptes cumulés par action ---"
sqlite3 "${DB}" "SELECT action || '=' || COUNT(*) \
  FROM AuditLog \
  WHERE action IN ('ADMIN_PASSWORD_RESET','ADMIN_TOTP_RESET','ADMIN_CREATED') \
  GROUP BY action;"
echo "--- 6 dernières lignes AuditLog ---"
sqlite3 "${DB}" "SELECT createdAt || '  ' || action \
  || '  actorRole=' || COALESCE(actorRole,'null') \
  || '  entityId=' || COALESCE(substr(entityId,1,12),'null') \
  FROM AuditLog ORDER BY createdAt DESC LIMIT 6;"

# Sanity bcrypt : compareSync(mot de passe généré, hash relu en DB) — via STDIN+ENV.
H_ADMIN_DB="$(sqlite3 "${DB}" "SELECT passwordHash FROM User WHERE email='${ADMIN_EMAIL}';")"
H_AUDIT_DB="$(sqlite3 "${DB}" "SELECT passwordHash FROM User WHERE email='${AUDIT_EMAIL}';")"
BC_OUT="$(printf '%s\n%s' "${P1}" "${P2}" \
  | HPP_BCRYPTJS="${BCRYPTJS}" HPP_H1="${H_ADMIN_DB}" HPP_H2="${H_AUDIT_DB}" node -e '
    const b = require(process.env.HPP_BCRYPTJS);
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => { s += d; });
    process.stdin.on("end", () => {
      const parts = s.split("\n");
      const r1 = b.compareSync(parts[0], process.env.HPP_H1);
      const r2 = b.compareSync(parts[1], process.env.HPP_H2);
      process.stdout.write("bcrypt_sanity admin=" + (r1 ? "MATCH_OK" : "MISMATCH")
        + " audit=" + (r2 ? "MATCH_OK" : "MISMATCH"));
    });
  ')"
echo "${BC_OUT}"
if printf '%s' "${BC_OUT}" | grep -q 'MISMATCH'; then
  echo "ERREUR: sanity bcrypt en échec — ABANDON (base restaurable depuis ${BAK_CP})." >&2
  exit 1
fi

echo "sha256 DB APRÈS opérations :"
sha256sum "${DB}"

# -----------------------------------------------------------------------------
# [5/6] SCEAU QR — lecture seule (aucune modification)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 5/6] Sceau QR — empreintes statiques + pm2 hpp-qr (lecture seule)"
if [ -d "${QR_PUBLIC}" ]; then
  for f in QR_HPP_official.svg QR_HPP_official.png QR_HPP_official_print.png; do
    if [ -f "${QR_PUBLIC}/${f}" ]; then
      sha256sum "${QR_PUBLIC}/${f}" || true
      md5sum "${QR_PUBLIC}/${f}" || true
    else
      echo "  [WARN] fichier QR absent : ${QR_PUBLIC}/${f}"
    fi
  done
else
  echo "  [WARN] répertoire QR absent : ${QR_PUBLIC}"
fi
if command -v pm2 >/dev/null 2>&1; then
  echo "--- pm2 (attendu : hpp-qr avec 0 redémarrage) ---"
  pm2 ls | grep -E 'hpp-qr' || echo "  [WARN] hpp-qr introuvable dans pm2 ls"
  pm2 jlist 2>/dev/null | node -e '
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => { s += d; });
    process.stdin.on("end", () => {
      try {
        const j = JSON.parse(s);
        const m = j.find((p) => p && p.name === "hpp-qr");
        if (!m) { console.log("  [WARN] hpp-qr absent de pm2 jlist"); return; }
        const r = m.pm2_env ? m.pm2_env.restart_time : -1;
        console.log("  hpp-qr restart_time=" + r
          + (r === 0 ? "  (OK — app scellée non redémarrée)" : "  (WARN — redémarrages constatés)"));
      } catch (e) { console.log("  [WARN] pm2 jlist non parsable — se fier à pm2 ls"); }
    });
  ' || echo "  [WARN] lecture pm2 jlist impossible — se fier à pm2 ls"
else
  echo "  [WARN] pm2 absent du PATH — vérifier manuellement : pm2 ls | grep hpp-qr (restarts == 0 attendu)"
fi
echo "(sceau QR : affichage informatif uniquement — ce script ne modifie rien ici)"

# -----------------------------------------------------------------------------
# [6/6] RAPPELS + CREDENTIALS_PRINT_ONCE (dernier bloc de la sortie)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 6/6] Rappels fin d'opération"
cat <<'RMP'
 1. Transférer les 2 identifiants (bloc ci-dessous) à la direction HPP par un canal
    sûr, puis SUPPRIMER le log de cette exécution :
      rm ~/admin-reset-*.log        # (ou shred -u) — les mots de passe n'existent nulle part ailleurs
 2. Noter l'opération dans docs/DECISIONS_LOG.md (BREAK_GLASS §6 : date + raison) —
    compléter l'entrée D-P7.5-ADMIN-ACCESS avec la date d'exécution PROD.
 3. 1re connexion direction → enrôlement TOTP obligatoire automatique (QR + 6 codes
    de secours) sur /api/auth/gestion/login (totpSecret=NULL) — rien à faire côté serveur.
 4. Aucun pm2 restart requis : tokenVersion est vérifié à chaque requête ; tous les
    JWT et refresh tokens antérieurs sont invalidés.
 5. Contrôler /gestion/audit : 3 lignes ADMIN_PASSWORD_RESET / ADMIN_TOTP_RESET /
    ADMIN_CREATED visibles (actions critiques) sans aucune valeur de mot de passe.
RMP

echo "===================================================================="
echo " CREDENTIALS_PRINT_ONCE — affichage unique, jamais stocké ni journalisé"
echo "===================================================================="
echo "${ADMIN_EMAIL} : ${P1}"
echo "${AUDIT_EMAIL} : ${P2}"
echo "===================================================================="
echo "(Communiquer à la direction HPP puis effacer ce log — ces valeurs ne sont conservées nulle part.)"

# Hygiène : purge des variables contenant les secrets avant la fin du run.
unset P1 P2 P1_HASH P2_HASH H_ADMIN_DB H_AUDIT_DB
