#!/usr/bin/env bash
# =============================================================================
# admin-access-reset-prod-minimal-v2.sh — BREAK_GLASS.md §2/§3 scénarios A+B
# Variante MINIMALE v2 — schéma prod ACTUEL (pré-Phase 7.5) + PRÉ-ENRÔLEMENT TOTP
# =============================================================================
# DIFFÉRENCE CLÉ avec admin-access-reset-prod-minimal.sh (v1) :
#   Le bundle /login DÉPLOYÉ sur la prod (vérifié le 2026-12-22, inspection du
#   chunk client) ne peut PAS afficher l'écran d'enrôlement : la réponse
#   d'enrôlement (HTTP 200 + ok:false + totpEnrollment) tombe dans la branche
#   « succès » (toast « Connexion réussie » + rebond /login) — le panneau
#   ambré (secret + codes de secours) n'est JAMAIS atteignable sur le build
#   actuel. Exécuter le reset v1 SANS redéploiement verrouillerait donc le
#   compte (secret créé côté serveur, jamais montré).
#   ⇒ v2 PRÉ-ENRÔLE le TOTP HORS-LIGNE : le script génère lui-même
#     - le secret TOTP (base32, 32 car., compatible otplib/RFC 6238),
#     - 6 codes de secours (8 hex maj., hashés sha256 comme l'app),
#   les écrit en base (totpSecret + backupCodes) et les IMPRIME une seule
#   fois (CREDENTIALS_PRINT_ONCE). La direction se connecte ensuite avec le
#   nouveau mot de passe + UN CODE DE SECOURS tapé dans le champ TOTP (aucun
#   téléphone, aucun scan, aucun écran d'enrôlement requis) — l'écran
#   « Code TOTP requis » affiché par la prod accepte les codes de secours
#   (placeholder « Code à 6 chiffres OU code de secours », fallback confirmé
#   dans la route déployée, Phase 1). Alternative : saisir la clé manuellement
#   dans une app d'authentification (téléphone ou PC).
#
# Ce script ne contient AUCUN secret : mots de passe, secrets TOTP et codes de
# secours sont générés à l'EXÉCUTION (node crypto), imprimés UNE SEULE fois en
# fin de sortie (CREDENTIALS_PRINT_ONCE), jamais écrits en clair en DB (hash
# sha256 pour les codes), ni dans un fichier/log.
#
# USAGE (sur le VPS, SSH détenu par la direction — BREAK_GLASS §7) :
#   bash admin-access-reset-prod-minimal-v2.sh 2>&1 | tee ~/admin-reset-v2-$(date +%F-%H%M).log
#   → transférer les identifiants (canal sûr) puis SUPPRIMER le log :
#     rm ~/admin-reset-v2-*.log   (ou shred -u)
# ⚠ NE JAMAIS exécuter avec `bash -x` / `set -x` (exposerait les secrets).
# ⚠ RERUN SÛR : ré-exécutable (idempotent) — régénère tout ; les anciens
#   codes/secret deviennent invalides, les nouveaux sont réimprimés.
#
# Après le déploiement Phase 7.5, utiliser le runbook complet
# admin-access-reset-prod.sh (preflight schéma 7.5). L'écran d'enrôlement
# in-app corrigé (affiche la clé en texte + bouton Copier) arrivera avec
# ce déploiement.
#
# Surcharges TEST hors-VPS uniquement (sinon ne rien définir — défauts PROD) :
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

trap 'echo "!!! ERREUR (ligne $LINENO) — ABANDON. Restaurer si besoin depuis ${BACKUP_DIR}/custom.db.pre-admin-reset-min-v2.*" >&2' ERR

echo "=== BREAK_GLASS MINIMAL v2 (schéma pré-7.5 + pré-enrôlement TOTP) — accès ADMIN direction ==="
echo "Base cible : ${DB}"

# -----------------------------------------------------------------------------
# [0/7] PREFLIGHT — fichiers, outils, schéma minimal, backup
# -----------------------------------------------------------------------------
echo "[ÉTAPE 0/7] Preflight"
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
BAK_CP="${BACKUP_DIR}/custom.db.pre-admin-reset-min-v2.${TS}"
mkdir -p "${BACKUP_DIR}"
echo "sha256 DB AVANT :"; sha256sum "${DB}"
cp "${DB}" "${BAK_CP}"
sqlite3 "${DB}" ".backup '${BAK_CP}.snapshot'"
echo "Backups créés :"; ls -l "${BAK_CP}"*
sha256sum "${BAK_CP}" "${BAK_CP}.snapshot"

# -----------------------------------------------------------------------------
# [1/7] GÉNÉRATION : mots de passe + secrets TOTP (base32) + codes de secours
# -----------------------------------------------------------------------------
echo "[ÉTAPE 1/7] Génération des secrets (mots de passe, clés TOTP, codes de secours)"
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
gen_totp_secret() {
  # RFC 4648 base32 sans padding, 20 octets aléatoires → 32 caractères [A-Z2-7]
  node -e '
    const { randomBytes } = require("crypto");
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const raw = randomBytes(20);
    let out = "", bits = 0, cur = 0;
    for (const byte of raw) {
      cur = ((cur << 8) | byte) >>> 0; bits += 8;
      while (bits >= 5) { out += A[(cur >>> (bits - 5)) & 31]; bits -= 5; }
      cur &= (1 << bits) - 1;
    }
    if (bits > 0) out += A[(cur << (5 - bits)) & 31];
    process.stdout.write(out);
  '
}
gen_backup_codes() {
  # 6 codes de 8 hex majuscules — IDENTIQUE au générateur de la route login
  # (randomBytes(4).toString("hex").toUpperCase())
  node -e '
    const { randomBytes } = require("crypto");
    const codes = Array.from({ length: 6 }, () => randomBytes(4).toString("hex").toUpperCase());
    process.stdout.write(codes.join("\n"));
  '
}
codes_to_json() {
  # [{hash: sha256hex}] — IDENTIQUE au format stocké/lu par la route login
  printf '%s\n' "$1" | node -e '
    const { createHash } = require("crypto");
    let s = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => { s += d; });
    process.stdin.on("end", () => {
      const codes = s.trim().split(/\s+/);
      if (codes.length !== 6) { process.exit(1); }
      const uniq = new Set(codes);
      if (uniq.size !== 6) { process.exit(1); }
      process.stdout.write(JSON.stringify(codes.map((c) => ({ hash: createHash("sha256").update(c).digest("hex") }))));
    });
  '
}
otpauth_uri() {
  # Équivalent generateURI({strategy:'totp', secret, issuer:'HPP Gestion', label:email})
  printf 'otpauth://totp/HPP%%20Gestion:%s?secret=%s&issuer=HPP%%20Gestion' \
    "$(printf '%s' "$1" | sed 's/@/%40/g')" "$2"
}

P1="$(gen_password)"
P2="$(gen_password)"
while [ "${P2}" = "${P1}" ]; do P2="$(gen_password)"; done
[ "${#P1}" -eq 20 ] && [ "${#P2}" -eq 20 ] || { echo "ERREUR: longueur mot de passe inattendue. ABANDON." >&2; exit 1; }
P1_HASH="$(printf '%s' "${P1}" | hash_password)"
P2_HASH="$(printf '%s' "${P2}" | hash_password)"
printf '%s' "${P1_HASH}" | grep -qE '^\$2[abmy]\$10\$[./A-Za-z0-9]{53}$' || { echo "ERREUR: hash p1 inattendu. ABANDON." >&2; exit 1; }
printf '%s' "${P2_HASH}" | grep -qE '^\$2[abmy]\$10\$[./A-Za-z0-9]{53}$' || { echo "ERREUR: hash p2 inattendu. ABANDON." >&2; exit 1; }

S1="$(gen_totp_secret)"; S2="$(gen_totp_secret)"
while [ "${S2}" = "${S1}" ]; do S2="$(gen_totp_secret)"; done
printf '%s' "${S1}" | grep -qE '^[A-Z2-7]{32}$' || { echo "ERREUR: secret TOTP admin inattendu. ABANDON." >&2; exit 1; }
printf '%s' "${S2}" | grep -qE '^[A-Z2-7]{32}$' || { echo "ERREUR: secret TOTP audit inattendu. ABANDON." >&2; exit 1; }

C1_CODES="$(gen_backup_codes)"
C2_CODES="$(gen_backup_codes)"
C1_JSON="$(codes_to_json "${C1_CODES}")"
C2_JSON="$(codes_to_json "${C2_CODES}")"
[ -n "${C1_JSON}" ] && [ -n "${C2_JSON}" ] || { echo "ERREUR: JSON codes de secours vide. ABANDON." >&2; exit 1; }
case "${C1_JSON}" in *\'*) echo "ERREUR: apostrophe inattendue dans le JSON codes (admin). ABANDON." >&2; exit 1 ;; esac
case "${C2_JSON}" in *\'*) echo "ERREUR: apostrophe inattendue dans le JSON codes (audit). ABANDON." >&2; exit 1 ;; esac

OTP1="$(otpauth_uri "${ADMIN_EMAIL}" "${S1}")"
OTP2="$(otpauth_uri "${AUDIT_EMAIL}" "${S2}")"
echo "OK: 2 mots de passe (20 car., 4 classes), 2 clés TOTP (base32 32 car.), 12 codes de secours générés"

# -----------------------------------------------------------------------------
# [2/7] MISE À JOUR ADMIN (schéma minimal — pas de colonnes 7.5) + TOTP pré-enrôlé
# -----------------------------------------------------------------------------
echo "[ÉTAPE 2/7] Réinitialisation ${ADMIN_EMAIL} (+ pré-enrôlement TOTP hors-ligne)"
UPD_OUT="$(sqlite3 "${DB}" <<SQL
.timeout 8000
UPDATE User SET
  passwordHash='${P1_HASH}',
  tokenVersion=tokenVersion+1,
  totpSecret='${S1}',
  backupCodes='${C1_JSON}',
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
echo "OK: ${ADMIN_EMAIL} réinitialisé (nouveau mot de passe, tokenVersion+1, TOTP PRÉ-ENRÔLÉ, 6 codes de secours, sessions invalidées)"

# -----------------------------------------------------------------------------
# [3/7] COMPTE DE SECOURS admin-audit@hpph.net (+ TOTP pré-enrôlé)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 3/7] Compte de secours ${AUDIT_EMAIL} (+ pré-enrôlement TOTP hors-ligne)"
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
  totpSecret='${S2}',
  backupCodes='${C2_JSON}',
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
        0, '${S2}', '${C2_JSON}', 1, ${NOW_MS}, ${NOW_MS});
SELECT 'rows_inserted=' || changes();
SQL
)"
  [ "${INS_OUT}" = "rows_inserted=1" ] || { echo "ERREUR: INSERT ${AUDIT_EMAIL} échoué. ABANDON." >&2; exit 1; }
fi
sqlite3 "${DB}" ".timeout 8000" "DELETE FROM RefreshToken WHERE userId='${AUDIT_ID}';"
echo "OK: ${AUDIT_EMAIL} ${AUDIT_MODE} (role=ADMIN, isActive=1, TOTP PRÉ-ENRÔLÉ, 6 codes, sessions purgées, id=${AUDIT_ID})"

# -----------------------------------------------------------------------------
# [4/7] JOURNAL D'AUDIT — 3 lignes SYSTEM, meta SANS aucune valeur secrète
# -----------------------------------------------------------------------------
echo "[ÉTAPE 4/7] Journal d'audit"
TV_AFTER="$(sqlite3 "${DB}" "SELECT tokenVersion FROM User WHERE email='${ADMIN_EMAIL}';")"
sqlite3 "${DB}" <<SQL
.timeout 8000
INSERT INTO AuditLog (id, actorId, actorRole, action, entity, entityId, meta, ip, createdAt) VALUES
  (lower(hex(randomblob(12))), NULL, 'SYSTEM', 'ADMIN_PASSWORD_RESET', 'USER', '${ADMIN_ID}',
   '{"reason":"Direction audit access - BREAK_GLASS minimal v2 (pre-7.5)","tokenVersion":${TV_AFTER}}',
   NULL, ${NOW_MS});
INSERT INTO AuditLog (id, actorId, actorRole, action, entity, entityId, meta, ip, createdAt) VALUES
  (lower(hex(randomblob(12))), NULL, 'SYSTEM', 'ADMIN_TOTP_RESET', 'USER', '${ADMIN_ID}',
   '{"reason":"Pre-enrollement hors-ligne (ecran enroll indisponible sur build courant)","preenroll":true}',
   NULL, ${NOW_MS});
INSERT INTO AuditLog (id, actorId, actorRole, action, entity, entityId, meta, ip, createdAt) VALUES
  (lower(hex(randomblob(12))), NULL, 'SYSTEM', 'ADMIN_CREATED', 'USER', '${AUDIT_ID}',
   '{"role":"ADMIN","mode":"${AUDIT_MODE}","reason":"Direction audit access - compte de secours","preenroll":true}',
   NULL, ${NOW_MS});
SQL
echo "OK: 3 entrées AuditLog écrites (aucune valeur de mot de passe/clé/code dans meta)"

# -----------------------------------------------------------------------------
# [5/7] VÉRIFICATIONS (lecture seule) + sanity bcrypt + cohérence TOTP/codes
# -----------------------------------------------------------------------------
echo "[ÉTAPE 5/7] Vérifications (lecture seule)"
echo "--- État APRÈS ---"
sqlite3 "${DB}" "SELECT email || ' | role=' || role || ' | isActive=' || isActive \
  || ' | tokenVersion=' || tokenVersion \
  || ' | pwHashLen=' || length(passwordHash) \
  || ' | totpLen=' || length(totpSecret) \
  || ' | codesHashes=' || ((length(backupCodes) - length(replace(backupCodes,'hash','')) + 1) / 4) \
  FROM User WHERE email IN ('${ADMIN_EMAIL}','${AUDIT_EMAIL}') ORDER BY email;"

STORED_S1="$(sqlite3 "${DB}" "SELECT totpSecret FROM User WHERE email='${ADMIN_EMAIL}';")"
STORED_S2="$(sqlite3 "${DB}" "SELECT totpSecret FROM User WHERE email='${AUDIT_EMAIL}';")"
[ "${STORED_S1}" = "${S1}" ] || { echo "ERREUR: secret TOTP admin stocké ≠ généré. ABANDON." >&2; exit 1; }
[ "${STORED_S2}" = "${S2}" ] || { echo "ERREUR: secret TOTP audit stocké ≠ généré. ABANDON." >&2; exit 1; }
echo "OK: clés TOTP stockées == générées (32 car. base32)"

sqlite3 "${DB}" "SELECT backupCodes FROM User WHERE email='${ADMIN_EMAIL}';" | node -e '
  const { createHash } = require("crypto");
  let s = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => { s += d; });
  process.stdin.on("end", () => {
    const arr = JSON.parse(s.trim());
    const okShape = Array.isArray(arr) && arr.length === 6
      && arr.every((x) => x && typeof x.hash === "string" && /^[0-9a-f]{64}$/.test(x.hash));
    if (!okShape) { console.error("ERREUR: JSON codes (admin) inattendu."); process.exit(1); }
    const wanted = s.trim().length; // ignoré
    console.log("OK: JSON codes admin = 6 hash sha256 valides");
  });
'
sqlite3 "${DB}" "SELECT backupCodes FROM User WHERE email='${AUDIT_EMAIL}';" | node -e '
  let s = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => { s += d; });
  process.stdin.on("end", () => {
    const arr = JSON.parse(s.trim());
    const okShape = Array.isArray(arr) && arr.length === 6
      && arr.every((x) => x && typeof x.hash === "string" && /^[0-9a-f]{64}$/.test(x.hash));
    if (!okShape) { console.error("ERREUR: JSON codes (audit) inattendu."); process.exit(1); }
    console.log("OK: JSON codes audit = 6 hash sha256 valides");
  });
'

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
# [6/7] SCEAU QR — lecture seule (WARN uniquement)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 6/7] Sceau QR (lecture seule)"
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
# [7/7] RAPPELS + CREDENTIALS_PRINT_ONCE (dernier bloc)
# -----------------------------------------------------------------------------
echo "[ÉTAPE 7/7] Rappels fin d'opération"
cat <<'RMP'
 1. Transférer le bloc d'identifiants ci-dessous par un canal sûr puis
    SUPPRIMER le log : rm ~/admin-reset-v2-*.log   (ou shred -u)
 2. Noter l'exécution dans docs/DECISIONS_LOG.md (BREAK_GLASS §6).
 3. 1re connexion SANS TÉLÉPHONE (https://hpph.net/login, onglet « Équipe HPP ») :
      - saisir le NOUVEAU mot de passe ;
      - l'écran « Code TOTP requis » apparaît (NORMAL — le TOTP est déjà
        actif) : taper UN CODE DE SECOURS (8 caractères) dans le champ
        « Code à 6 chiffres OU code de secours » → connexion OK ;
      - chaque code de secours ne sert qu'UNE fois (6 disponibles) ;
      - ALTERNATIVE durable : enregistrer la clé (base32) dans une app
        d'authentification SANS scanner — Google Authenticator : « + » →
        « Saisir une clé de configuration » (téléphone ou PC via extension
        navigateur « Authenticator » / WinAuth) → coller la clé → l'app
        produit les codes à 6 chiffres renouvelables.
 4. SI les codes et la clé sont perdus AVANT une connexion réussie :
    ré-exécuter ce script (idempotent — il régénère et réimprime tout).
 5. Le build actuel de la prod n'affiche PAS l'écran d'enrôlement (défaut
    vérifié) — c'est POURQUOI ce script pré-enrôle le TOTP hors-ligne.
    Le déploiement Phase 7.5 (planifié séparément) corrigera l'écran.
 6. Aucun pm2 restart requis : tokenVersion invalide tous les JWT/refresh
    tokens antérieurs dès la prochaine requête.
 7. Changer les mots de passe via l'app dès que la Phase 7.5 est déployée
    (changement self-service) ; en attendant, un rerun de ce script suffit.
RMP

echo "===================================================================="
echo " CREDENTIALS_PRINT_ONCE — affichage unique, jamais stocké ni journalisé"
echo "===================================================================="
echo "${ADMIN_EMAIL}"
echo "  Mot de passe      : ${P1}"
echo "  Clé TOTP (base32) : ${S1}"
echo "  URI otpauth       : ${OTP1}"
echo "  Codes de secours  : $(printf '%s' "${C1_CODES}" | tr '\n' ' ')"
echo "${AUDIT_EMAIL}"
echo "  Mot de passe      : ${P2}"
echo "  Clé TOTP (base32) : ${S2}"
echo "  URI otpauth       : ${OTP2}"
echo "  Codes de secours  : $(printf '%s' "${C2_CODES}" | tr '\n' ' ')"
echo "===================================================================="
echo "(Communiquer à la direction HPP puis effacer ce log — ces valeurs ne sont conservées nulle part.)"

unset P1 P2 P1_HASH P2_HASH S1 S2 C1_CODES C2_CODES C1_JSON C2_JSON OTP1 OTP2 H_ADMIN_DB H_AUDIT_DB
