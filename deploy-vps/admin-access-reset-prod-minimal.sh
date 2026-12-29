#!/usr/bin/env bash
# =============================================================================
# admin-access-reset-prod-minimal.sh — BREAK_GLASS.md §2/§3 scénarios A+B
# Variante MINIMALE compatible avec le schéma prod ACTUEL (avant déploiement
# Phase 7.5) : colonnes User id .. tokenVersion/totpSecret/backupCodes/isActive
# — SANS deactivatedAt/lastLoginAt (absentes de la prod au 2026-12-21).
#
# Contexte (DECISIONS_LOG D-P7.5-ADMIN-ACCESS) : la direction doit reprendre
# la main sur https://hpph.net (mot de passe seed par défaut encore actif)
# et ne peut PAS scanner un QR (téléphone indisponible) — l'écran d'enrôlement
# du login affiche le secret en TEXTE + 6 codes de secours utilisables comme
# code TOTP : aucun téléphone requis (voir rappels en fin de script).
#
# Ce script ne contient AUCUN secret : les 2 mots de passe sont générés à
# l'EXÉCUTION (node crypto), imprimés UNE SEULE fois en fin de sortie
# (CREDENTIALS_PRINT_ONCE), jamais écrits en DB/log/fichier.
#
# USAGE (sur le VPS, SSH détenu par la direction — BREAK_GLASS §7) :
#   bash admin-access-reset-prod-minimal.sh 2>&1 | tee ~/admin-reset-min-$(date +%F-%H%M).log
#   → transférer les identifiants (canal sûr) puis SUPPRIMER le log :
#     rm ~/admin-reset-min-*.log   (ou shred -u)
# ⚠ NE JAMAIS exécuter avec `bash -x` / `set -x`.
#
# Différence avec admin-access-reset-prod.sh : celui-ci exige la migration
# Phase 7.5 appliquée (preflight strict) — à utiliser APRÈS le déploiement 7.5.
# Surcharges TEST hors-VPS : HPP_DB, HPP_BCRYPTJS_DIR, HPP_BACKUP_DIR, HPP_QR_PUBLIC
# =============================================================================

set -euo pipefail

DB="${HPP_DB:-/opt/HPP-APP/db/custom.db}"
APP_STANDALONE="/opt/HPP-APP/.next/standalone"
BCRYPTJS="${HPP_BCRYPTJS_DIR:-${APP_STANDALONE}/node_modules/bcryptjs}"
BACKUP_DIR="${HPP_BACKUP_DIR:-/opt/HPP-APP/backups}"
QR_PUBLIC="${HPP_QR_PUBLIC:-/opt/HPP-QR/.next/standalone/public/qr}"

ADMIN_EMAIL="admin@hpph.net"
AUDIT_EMAIL="admin-audit@hpph.net"
# Format DateTime Prisma/SQLite : INTEGER epoch-ms (vérifié — Prisma écrit
# typeof(createdAt)=='integer' ; NE PAS insérer de TEXT ISO).
NOW_MS="(strftime('%s','now')*1000)"

trap 'echo "!!! ERREUR (ligne $LINENO) — ABANDON. Restaurer si besoin depuis ${BACKUP_DIR}/custom.db.pre-admin-reset-min.*" >&2' ERR

echo "=== BREAK_GLASS MINIMAL (schéma pré-7.5) — accès ADMIN direction ==="
echo "Base cible : ${DB}"

# -----------------------------------------------------------------------------
# [0/6] PREFLIGHT — fichiers, outils, schéma minimal, backup
# -----------------------------------------------------------------------------
echo "[ÉTAPE 0/6] Preflight"
if [ ! -f "${DB}" ]; then echo "ERREUR: base absente : ${DB}" >&2; exit 1; fi
if [ ! -w "${DB}" ] || [ ! -w "$(dirname "${DB}")" ]; then
  echo "ERREUR: ${DB} non accessible en écriture." >&2; exit 1
fi
command -v sqlite3 >/dev/null 2>&1 || { echo "ERREUR: sqlite3 introuvable (apt install sqlite3)." >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERREUR: node introuvable." >&2; exit 1; }
[ -d "${BCRYPTJS}" ] || { echo "ERREUR: bcryptjs introuvable : ${BCRYPTJS}" >&2; exit 1; }
echo "Outils : $(node --version) | sqlite3 $(sqlite3 --version | cut -d' ' -f1)"

# Colonnes MINIMALES requises (schéma prod actuel) — abort sinon.
USER_COLS="$(sqlite3 "${DB}" 'PRAGMA table_info(User);' | cut -d'|' -f2 | tr '\n' ' ')"
for c in id email passwordHash name role tokenVersion totpSecret backupCodes isActive updatedAt; do
  case " ${USER_COLS} " in
    *" ${c} "*) : ;;
    *) echo "ERREUR: colonne '${c}' absente de User — schéma inattendu. ABANDON." >&2; exit 1 ;;
  esac
done
AUDIT_COLS="$(sqlite3 "${DB}" 'PRAGMA table_info(AuditLog);' | cut -d'|' -f2 | tr '\n' ' ')"
for c in id actorId actorRole action entity entityId meta ip createdAt; do
  case " ${AUDIT_COLS} " in
    *" ${c} "*) : ;;
    *) echo "ERREUR: colonne '${c}' absente de AuditLog. ABANDON." >&2; exit 1 ;;
  esac
done
HAS_WEBAUTHN="$(sqlite3 "${DB}" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='WebAuthnCredential';")"

echo "--- État AVANT ---"
sqlite3 "${DB}" "SELECT email || ' | role=' || role || ' | isActive=' || isActive \
  || ' | tokenVersion=' || tokenVersion \
  || ' | totpSecret=' || CASE WHEN totpSecret IS NULL THEN 'null' ELSE 'SET' END \
  || ' | backupCodes=' || CASE WHEN backupCodes IS NULL THEN 'null' ELSE 'SET' END \
  FROM User WHERE email IN ('${ADMIN_EMAIL}','${AUDIT_EMAIL}') ORDER BY email;"

ADMIN_ID="$(sqlite3 "${DB}" "SELECT id FROM User WHERE email='${ADMIN_EMAIL}' AND role='ADMIN';")"
if [ -z "${ADMIN_ID}" ]; then
  echo "ERREUR: ${ADMIN_EMAIL} (role ADMIN) introuvable — ce script ne crée pas le compte principal. ABANDON." >&2
  exit 1
fi
echo "ADMIN principal trouvé : id=${ADMIN_ID}"

TS="$(date +%Y%m%d-%H%M%S)"
BAK_CP="${BACKUP_DIR}/custom.db.pre-admin-reset-min.${TS}"
mkdir -p "${BACKUP_DIR}"
echo "sha256 DB AVANT :"; sha256sum "${DB}"
cp "${DB}" "${BAK_CP}"
sqlite3 "${DB}" ".backup '${BAK_CP}.snapshot'"
echo "Backups créés :"; ls -l "${BAK_CP}"*
sha256sum "${BAK_CP}" "${BAK_CP}.snapshot"

# -----------------------------------------------------------------------------
# [1/6] GÉNÉRATION DES MOTS DE PASSE + HASH BCRYPT (cost 10, via STDIN)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 1/6] Génération des mots de passe + hash bcryptjs (cost 10)"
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
[ "${#P1}" -eq 20 ] && [ "${#P2}" -eq 20 ] || { echo "ERREUR: longueur mot de passe inattendue. ABANDON." >&2; exit 1; }
P1_HASH="$(printf '%s' "${P1}" | hash_password)"
P2_HASH="$(printf '%s' "${P2}" | hash_password)"
printf '%s' "${P1_HASH}" | grep -qE '^\$2[abmy]\$10\$[./A-Za-z0-9]{53}$' || { echo "ERREUR: hash p1 inattendu. ABANDON." >&2; exit 1; }
printf '%s' "${P2_HASH}" | grep -qE '^\$2[abmy]\$10\$[./A-Za-z0-9]{53}$' || { echo "ERREUR: hash p2 inattendu. ABANDON." >&2; exit 1; }
echo "OK: p1/p2 générés (20 car., 4 classes, distincts) — hash bcrypt cost 10 validés"

# -----------------------------------------------------------------------------
# [2/6] MISE À JOUR DES COMPTES (schéma minimal — pas de colonnes 7.5)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 2/6] Mise à jour des comptes (sqlite3 — ${DB})"
UPD_OUT="$(sqlite3 "${DB}" <<SQL
.timeout 8000
UPDATE User SET
  passwordHash='${P1_HASH}',
  tokenVersion=tokenVersion+1,
  totpSecret=NULL,
  backupCodes=NULL,
  isActive=1,
  updatedAt=${NOW_MS}
WHERE email='${ADMIN_EMAIL}' AND role='ADMIN';
SELECT 'rows_updated=' || changes();
DELETE FROM RefreshToken WHERE userId='${ADMIN_ID}';
SQL
)"
if [ "${UPD_OUT}" != "rows_updated=1" ]; then
  echo "ERREUR: UPDATE ${ADMIN_EMAIL} — 0 ligne affectée. ABANDON." >&2; exit 1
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
  echo "(table WebAuthnCredential absente — purge biométrie ignorée)"
fi
echo "OK: ${ADMIN_EMAIL} réinitialisé (passwordHash remplacé, tokenVersion+1, TOTP/codes purgés, sessions invalidées)"

AUDIT_EXISTS="$(sqlite3 "${DB}" "SELECT COUNT(*) FROM User WHERE email='${AUDIT_EMAIL}';")"
AUDIT_ID="$(sqlite3 "${DB}" "SELECT id FROM User WHERE email='${AUDIT_EMAIL}';")"
AUDIT_MODE="created"
if [ "${AUDIT_EXISTS}" != "0" ]; then
  echo "[WARN] ${AUDIT_EMAIL} existe déjà (id=${AUDIT_ID}) — UPDATE en place (tokenVersion+1)."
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
  [ "${UPD_B_OUT}" = "rows_updated=1" ] || { echo "ERREUR: UPDATE ${AUDIT_EMAIL} — 0 ligne. ABANDON." >&2; exit 1; }
else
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
  [ "${INS_OUT}" = "rows_inserted=1" ] || { echo "ERREUR: INSERT ${AUDIT_EMAIL} échoué. ABANDON." >&2; exit 1; }
fi
sqlite3 "${DB}" ".timeout 8000" "DELETE FROM RefreshToken WHERE userId='${AUDIT_ID}';"
echo "OK: ${AUDIT_EMAIL} ${AUDIT_MODE} (role=ADMIN, isActive=1, TOTP/codes=NULL, sessions purgées, id=${AUDIT_ID})"

# -----------------------------------------------------------------------------
# [3/6] JOURNAL D'AUDIT — 3 lignes SYSTEM, meta SANS mot de passe
# -----------------------------------------------------------------------------
echo "[ÉTAPE 3/6] Journal d'audit"
TV_AFTER="$(sqlite3 "${DB}" "SELECT tokenVersion FROM User WHERE email='${ADMIN_EMAIL}';")"
sqlite3 "${DB}" <<SQL
.timeout 8000
INSERT INTO AuditLog (id, actorId, actorRole, action, entity, entityId, meta, ip, createdAt) VALUES
  (lower(hex(randomblob(12))), NULL, 'SYSTEM', 'ADMIN_PASSWORD_RESET', 'USER', '${ADMIN_ID}',
   '{"reason":"Direction audit access - BREAK_GLASS minimal (pre-7.5)","tokenVersion":${TV_AFTER}}',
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
# [4/6] VÉRIFICATIONS (lecture seule) + sanity bcrypt
# -----------------------------------------------------------------------------
echo "[ÉTAPE 4/6] Vérifications (lecture seule)"
echo "--- État APRÈS ---"
sqlite3 "${DB}" "SELECT email || ' | role=' || role || ' | isActive=' || isActive \
  || ' | tokenVersion=' || tokenVersion \
  || ' | pwHashLen=' || length(passwordHash) \
  || ' | totpSecret=' || CASE WHEN totpSecret IS NULL THEN 'null' ELSE 'SET' END \
  || ' | backupCodes=' || CASE WHEN backupCodes IS NULL THEN 'null' ELSE 'SET' END \
  FROM User WHERE email IN ('${ADMIN_EMAIL}','${AUDIT_EMAIL}') ORDER BY email;"
echo "--- Sessions résiduelles (attendu : 0 / 0) ---"
if [ "${HAS_WEBAUTHN}" != "0" ]; then
  sqlite3 "${DB}" "SELECT 'RefreshToken admin=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${ADMIN_ID}') \
    || ' | RefreshToken audit=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${AUDIT_ID}') \
    || ' | WebAuthn admin=' || (SELECT COUNT(*) FROM WebAuthnCredential WHERE userId='${ADMIN_ID}');"
else
  sqlite3 "${DB}" "SELECT 'RefreshToken admin=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${ADMIN_ID}') \
    || ' | RefreshToken audit=' || (SELECT COUNT(*) FROM RefreshToken WHERE userId='${AUDIT_ID}');"
fi
echo "--- AuditLog : comptes par action ---"
sqlite3 "${DB}" "SELECT action || '=' || COUNT(*) FROM AuditLog \
  WHERE action IN ('ADMIN_PASSWORD_RESET','ADMIN_TOTP_RESET','ADMIN_CREATED') GROUP BY action;"
echo "--- 6 dernières lignes AuditLog ---"
sqlite3 "${DB}" "SELECT createdAt || '  ' || action \
  || '  actorRole=' || COALESCE(actorRole,'null') \
  || '  entityId=' || COALESCE(substr(entityId,1,12),'null') \
  FROM AuditLog ORDER BY createdAt DESC LIMIT 6;"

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
  echo "ERREUR: sanity bcrypt en échec — ABANDON (base restaurable depuis ${BAK_CP})." >&2; exit 1
fi
echo "sha256 DB APRÈS :"; sha256sum "${DB}"

# -----------------------------------------------------------------------------
# [5/6] SCEAU QR — lecture seule
# -----------------------------------------------------------------------------
echo "[ÉTAPE 5/6] Sceau QR (lecture seule)"
if [ -d "${QR_PUBLIC}" ]; then
  for f in QR_HPP_official.svg QR_HPP_official.png QR_HPP_official_print.png; do
    if [ -f "${QR_PUBLIC}/${f}" ]; then sha256sum "${QR_PUBLIC}/${f}" || true; fi
  done
else
  echo "  [WARN] répertoire QR absent : ${QR_PUBLIC}"
fi
if command -v pm2 >/dev/null 2>&1; then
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
      } catch (e) { console.log("  [WARN] pm2 jlist non parsable"); }
    });
  ' || echo "  [WARN] lecture pm2 impossible — vérifier : pm2 ls | grep hpp-qr"
else
  echo "  [WARN] pm2 absent du PATH — vérifier manuellement (restarts hpp-qr == 0 attendu)"
fi

# -----------------------------------------------------------------------------
# [6/6] RAPPELS + CREDENTIALS_PRINT_ONCE (dernier bloc)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 6/6] Rappels fin d'opération"
cat <<'RMP'
 1. Transférer les 2 identifiants (bloc ci-dessous) par un canal sûr puis
    SUPPRIMER le log : rm ~/admin-reset-min-*.log   (ou shred -u)
 2. Noter l'exécution dans docs/DECISIONS_LOG.md (BREAK_GLASS §6) — compléter
    l'entrée D-P7.5-ADMIN-ACCESS avec la date d'exécution PROD.
 3. 1re connexion SANS TÉLÉPHONE (écran d'enrôlement du /login) :
      - l'écran affiche le SECRET TOTP en texte (bandeau ambré) ET les
        6 codes de secours : les sauvegarder IMMÉDIATEMENT ;
      - Option A (sans app) : utiliser un CODE DE SECOURS comme « code »
        dans le champ TOTP — le champ accepte « code à 6 chiffres OU code
        de secours ». Répéter à chaque connexion jusqu'au téléphone réparé.
      - Option B (app de bureau) : extension « Authenticator » du navigateur
        → ajouter une clé manuellement → coller le secret texte affiché.
    Si les codes/secret sont perdus avant connexion : relancer ce script
    (il régénère tout, idempotent).
 4. Aucun pm2 restart requis : tokenVersion invalide tous les JWT/refresh
    tokens antérieurs dès la prochaine requête.
 5. Le mot de passe seed précédent était public (défaut du dépôt) — les
    identifiants ci-dessous le remplacent : les changer à la 1re connexion
    dès que possible (le changement self-service staff arrive avec la
    Phase 7.5 ; en attendant un nouveau passage BREAK_GLASS suffit).
 6. Les outils admin Phase 7.5 (staff/audit/settings/reports/system) ne
    seront présents sur la prod qu'APRÈS son déploiement (runbook complet
    admin-access-reset-prod.sh exige ce schéma).
RMP

echo "===================================================================="
echo " CREDENTIALS_PRINT_ONCE — affichage unique, jamais stocké ni journalisé"
echo "===================================================================="
echo "${ADMIN_EMAIL} : ${P1}"
echo "${AUDIT_EMAIL} : ${P2}"
echo "===================================================================="
echo "(Communiquer à la direction HPP puis effacer ce log — ces valeurs ne sont conservées nulle part.)"

unset P1 P2 P1_HASH P2_HASH H_ADMIN_DB H_AUDIT_DB
