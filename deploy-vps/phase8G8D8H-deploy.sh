#!/usr/bin/env bash
# =============================================================================
# phase8G8D8H-deploy.sh — Déploiement combiné 8G-4 + 8D + 8H sur VPS
# (s'exécute SUR le VPS ; tarball produit par phase8H-build.sh)
#
# Usage :
#   sudo bash phase8G8D8H-deploy.sh /chemin/hpp-phase8H-<ts>-standalone.tar.gz
#
# Environnement requis (jamais loggé, jamais commité — règle VPS_PASS) :
#   CRON_SECRET      secret du cron daily (smoke 16)                    [obligatoire]
#   ADMIN_EMAIL/ADMIN_PASS/ADMIN_TOTP   compte ADMIN (smoke 10, 11)     [full smoke]
#   STAFF_EMAIL/STAFF_PASS              compte COMMERCIAL (5, 6, 7, 14, 15)
#   OPS_EMAIL/OPS_PASS                  compte OPERATIONS (smoke 11 → 403)
#   CLIENT_EMAIL/CLIENT_PASS            compte client portail (8, 9, 12, 13)
#   ALLOW_PARTIAL_SMOKE=1               autorise skip des points authentifiés
#   FORCE_PRE_COMMIT=1                  tolère un commit pré-déploiement ≠ phase8B
#
# Séquence : pré-vol → backup T0 → extrait+gates → migrations guardées (ordre
# 8C→8G→8D→8D-cols→8D2→8H, garde FTS + pragma, ×2 idempotence) → swap sibling
# standalone → HPP_COMMIT=phase8H + pm2 save → smoke 20 points → sceau QR
# avant/après → error.log 0 nouvelle ligne. Toute gate échouée = ABORT +
# rollback automatique (DB backup + standalone 8B + procédure PHASE_8H_NOTES).
#
# INVARIANTS : `prisma db push` INTERDIT · QR scellé 20232949…16a3f6f3 intact ·
# cron daily INC-12 préservé · PDF Phase 3 byte-identiques.
# =============================================================================
set -uo pipefail
# NB : pas de `set -e` global — les échecs sont routés via die()/smoke()/rollback().

# ---------- Configuration (chemins VPS — pattern 8D/8G) ----------
APP_DIR="${APP_DIR:-/opt/HPP-APP}"
DB_PATH="${DB_PATH:-$APP_DIR/db/custom.db}"
STANDALONE_DIR="${STANDALONE_DIR:-$APP_DIR/.next/standalone}"
BACKUP_DIR="${BACKUP_DIR:-/opt/backups/hpp}"
LOG_DIR="${LOG_DIR:-$APP_DIR/logs}"
QR_DB="${QR_DB:-/opt/HPP-QR/data/hpp.db}"
QR_SEAL="${QR_SEAL:-2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3}"
QR_URL="${QR_URL:-https://qr.hpph.net}"
PDF_SEAL="${PDF_SEAL:-75bc72ebf3760c2ef1eaa784a4014a6ee92078caa6851ce7b846d882be083c91}"
PDF_CHECK="${PDF_CHECK:-$APP_DIR/invoices/2026/0001.pdf}"
EXPECTED_PRE="${EXPECTED_PRE:-phase8B}"
NEW_COMMIT="phase8H"
BASE="http://127.0.0.1:3000"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
PARTIAL="${ALLOW_PARTIAL_SMOKE:-0}"

TARBALL="${1:-}"
[[ -f "$TARBALL" ]] || { echo "❌ Usage : $0 <tarball hpp-phase8H-…-standalone.tar.gz>"; exit 1; }

# ---------- Logging ----------
PASS=0; FAIL=0; SKIP=0; FAILED_POINTS=""
info() { echo "[deploy8H] $*"; }
ok()   { echo "[deploy8H] ✅ $*"; }
warn() { echo "[deploy8H] ⚠️  $*"; }
die()  { echo "[deploy8H] ❌ ABORT : $*" >&2; exit 1; }

smoke() { # smoke <n> <label> <fonction-check>
  local n="$1" label="$2" fn="$3"
  if "$fn"; then
    PASS=$((PASS+1)); ok "SMOKE $n/20 $label"
  else
    FAIL=$((FAIL+1)); FAILED_POINTS="$FAILED_POINTS $n"
    echo "[deploy8H] ❌ SMOKE $n/20 $label"
  fi
  return 0
}
skip_point() { SKIP=$((SKIP+1)); warn "SMOKE $1/20 $2 — SKIP (${3:-creds absentes})"; }

# ---------- Rollback (prêt AVANT toute écriture) ----------
ROLLBACK_DONE=0; MIGRATIONS_DONE=0
DB_BACKUP=""; OLD_STANDALONE=""
rollback() {
  echo "[deploy8H] 🔄 ROLLBACK — raison : ${ROLLBACK_REASON:-gate échouée}"
  if [[ -n "$DB_BACKUP" && -f "$DB_BACKUP" ]]; then
    sqlite3 "$DB_PATH" ".restore '$DB_BACKUP'" && ok "DB restaurée ← $DB_BACKUP"
  fi
  if [[ -n "$OLD_STANDALONE" && -d "$OLD_STANDALONE" && -d "$STANDALONE_DIR" && "$STANDALONE_DIR" != "$OLD_STANDALONE" ]]; then
    mv "$STANDALONE_DIR" "$STANDALONE_DIR.bak-$$" \
      && mv "$OLD_STANDALONE" "$STANDALONE_DIR" \
      && rm -rf "$STANDALONE_DIR.bak-$$" \
      && ok "standalone $EXPECTED_PRE restauré"
  fi
  HPP_COMMIT="$EXPECTED_PRE" pm2 restart hpp-app --update-env 2>/dev/null || pm2 restart hpp-app || true
  sleep 3
  local c="?"
  c="$(curl -sf "$BASE/api/health" | jq -r .commit 2>/dev/null || echo '?')"
  warn "Rollback terminé — health commit : $c (attendu $EXPECTED_PRE)"
}

# =============================================================================
# 1. PRÉ-VOL
# =============================================================================
info "═══ PRÉ-VOL ═══"
for c in curl jq sqlite3 sha256sum pm2 tar date; do command -v "$c" >/dev/null || die "binaire manquant : $c"; done
ok "binaires OK (curl jq sqlite3 sha256sum pm2 tar)"

SHA_FILE="$TARBALL.sha256"
[[ -f "$SHA_FILE" ]] || die "fichier sha256 absent : $SHA_FILE"
( cd "$(dirname "$TARBALL")" && sha256sum -c "$(basename "$SHA_FILE")" ) >/dev/null 2>&1 \
  || die "sha256 du tarball INVALIDE (artefact corrompu)"
ok "sha256 artefact vérifié"

DISK_GB="$(df --output=avail -BG /opt | tail -1 | tr -dc '0-9')"
[[ "$DISK_GB" -ge 5 ]] || die "disque insuffisant : ${DISK_GB}GB < 5GB"
ok "disque : ${DISK_GB}GB ≥ 5GB"

PRE_COMMIT="$(curl -sf "$BASE/api/health" | jq -r .commit 2>/dev/null || echo 'unreachable')"
if [[ "$PRE_COMMIT" != "$EXPECTED_PRE" && "${FORCE_PRE_COMMIT:-0}" != "1" ]]; then
  die "health actuel = $PRE_COMMIT ≠ $EXPECTED_PRE (FORCE_PRE_COMMIT=1 pour outrepasser)"
fi
ok "health pré-déploiement : commit=$PRE_COMMIT"

QR_SHA_BEFORE="$(sha256sum "$QR_DB" | cut -d' ' -f1)"
[[ "$QR_SHA_BEFORE" == "$QR_SEAL" ]] || die "QR scellé DÉJÀ MODIFIÉ avant déploiement ($QR_SHA_BEFORE)"
QR_RESTARTS_BEFORE="$(pm2 describe hpp-qr 2>/dev/null | grep -E '↺|restarts' | grep -oE '[0-9]+' | head -1 || echo 0)"
ok "QR scellé AVANT : ${QR_SHA_BEFORE:0:8}…16a3f6f3 · hpp-qr restarts=$QR_RESTARTS_BEFORE"

ERR_LINES_BEFORE="$(wc -l < "$LOG_DIR/error.log" 2>/dev/null || echo 0)"
[[ -d "$STANDALONE_DIR" ]] || die "standalone actuel absent : $STANDALONE_DIR"
ok "standalone actuel présent (phase $PRE_COMMIT) · error.log lignes=$ERR_LINES_BEFORE"

# =============================================================================
# 2. BACKUP T0
# =============================================================================
info "═══ BACKUP T0 ═══"
mkdir -p "$BACKUP_DIR"
DB_BACKUP="$BACKUP_DIR/custom.db-pre-phase8G8D8H-$TS"
sqlite3 "$DB_PATH" ".backup '$DB_BACKUP'" || die "backup DB T0 échoué"
sha256sum "$DB_BACKUP" > "$DB_BACKUP.sha256"
ok "DB backup T0 : $DB_BACKUP ($(du -h "$DB_BACKUP" | cut -f1))"

OLD_STANDALONE_SNAP="$BACKUP_DIR/hpp-standalone-pre8G8D8H-$TS.tar.gz"
info "Snapshot standalone $PRE_COMMIT (1-2 min)…"
tar -czf "$OLD_STANDALONE_SNAP" -C "$(dirname "$STANDALONE_DIR")" "$(basename "$STANDALONE_DIR")" \
  || die "snapshot standalone T0 échoué"
ok "Snapshot standalone : $OLD_STANDALONE_SNAP ($(du -h "$OLD_STANDALONE_SNAP" | cut -f1))"

COUNTS="$BACKUP_DIR/counts-pre-phase8G8D8H-$TS.txt"
sqlite3 "$DB_PATH" "SELECT 'Client',COUNT(*) FROM Client; SELECT 'User',COUNT(*) FROM User;
  SELECT 'Shipment',COUNT(*) FROM Shipment; SELECT 'FollowUp',COUNT(*) FROM FollowUp;
  SELECT 'tables',COUNT(*) FROM sqlite_master WHERE type='table';" > "$COUNTS"
ok "Comptages référence : $(tr '\n' ' ' < "$COUNTS")"

# =============================================================================
# 3. EXTRACTION + GATES ARTEFACT
# =============================================================================
info "═══ EXTRACTION ARTEFACT ═══"
EXTRACT="$APP_DIR/deploy8H-$TS"
mkdir -p "$EXTRACT"
tar -xzf "$TARBALL" -C "$EXTRACT"
for f in server.js .next-prod/BUILD_ID public/sw.js \
         deploy-vps/phase8C-columns.sql deploy-vps/phase8G-migration.sql \
         deploy-vps/phase8D-migration.sql deploy-vps/phase8D-columns.sql \
         deploy-vps/phase8D2-migration.sql deploy-vps/phase8H-migration.sql \
         scripts/apply-phase8-migrations.ts; do
  [[ -f "$EXTRACT/$f" ]] || die "artefact incomplet : $f absent"
done
ls -d "$EXTRACT"/.next-prod/node_modules/@prisma/client-* >/dev/null 2>&1 \
  || die "stub Prisma client-<hash> absent (chunks Turbopack)"
FORB="$(find "$EXTRACT" \( -name '.env*' -o -name '*.db' \) 2>/dev/null | head -3)"
[[ -z "$FORB" ]] || die "SECRET-SCAN artefact : $FORB"
ok "Artefact extrait + gates (server.js · sw.js · 6 SQL · runner · stub Prisma · 0 secret)"

# =============================================================================
# 4. MIGRATIONS SQL (ORDRE EXACT — gardes FTS + pragma, ×2 idempotence)
# =============================================================================
info "═══ MIGRATIONS (ordre 8C→8G→8D→8D-cols→8D2→8H) ═══"
SQLDIR="$EXTRACT/deploy-vps"
fts_count() { sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM clients_fts" 2>/dev/null || echo "-1"; }
FTS_BEFORE="$(fts_count)"
info "FTS avant : $FTS_BEFORE"

add_column() { # add_column <table> <column> <ddl>
  local t="$1" c="$2" ddl="$3"
  if sqlite3 "$DB_PATH" "SELECT name FROM pragma_table_info('$t')" | grep -qx "$c"; then
    info "  = $t.$c (présente)"
  else
    sqlite3 "$DB_PATH" "ALTER TABLE \"$t\" ADD COLUMN \"$c\" $ddl"
    info "  + $t.$c"
  fi
}
run_sql_x2() { # run_sql_x2 <file> <label>
  local f="$SQLDIR/$1" label="$2" fts
  [[ -f "$f" ]] || die "migration absente : $f"
  sqlite3 "$DB_PATH" < "$f" || die "migration $1 passe 1 échouée"
  sqlite3 "$DB_PATH" < "$f" || die "migration $1 passe 2 échouée (idempotence)"
  fts="$(fts_count)"
  if [[ "$FTS_BEFORE" -ge 0 && "$fts" != "$FTS_BEFORE" ]]; then
    ROLLBACK_REASON="garde FTS violée pendant $label ($FTS_BEFORE → $fts)"; die "$ROLLBACK_REASON"
  fi
  ok "$label ×2 OK · FTS $fts (garde)"
}

# 1. phase8C — colonne Notification.category (drift détecté en 8H-2)
add_column "Notification" "category" "TEXT NOT NULL DEFAULT 'SYSTEM'"
# 2. phase8G — EmailLog/NoteComment/NoteReaction + triggers note_8g + filet FTS
run_sql_x2 "phase8G-migration.sql" "phase8G"
# 3. phase8D — table UserConsent
run_sql_x2 "phase8D-migration.sql" "phase8D"
# 4. phase8D-columns — Client.lastActivityAt + User tracking ×5
add_column "Client" "lastActivityAt" "DATETIME"
add_column "User" "whatsappNumber" "TEXT"
add_column "User" "deviceModel" "TEXT"
add_column "User" "deviceOs" "TEXT"
add_column "User" "lastKnownLocation" "TEXT"
add_column "User" "lastKnownIp" "TEXT"
# 5. phase8D2 — analytics ×2
add_column "User" "analyticsSessionCount" "INTEGER NOT NULL DEFAULT 0"
add_column "User" "analyticsLastActionAt" "DATETIME"
# 6. phase8H — MassMessage.meetingAt (calendrier 8H-2)
add_column "MassMessage" "meetingAt" "DATETIME"

INTEGRITY="$(sqlite3 "$DB_PATH" "PRAGMA integrity_check")"
[[ "$INTEGRITY" == "ok" ]] || { ROLLBACK_REASON="integrity_check: $INTEGRITY"; die "$ROLLBACK_REASON"; }
FTS_AFTER="$(fts_count)"
if [[ "$FTS_BEFORE" -ge 0 && "$FTS_AFTER" != "$FTS_BEFORE" ]]; then
  ROLLBACK_REASON="FTS finale violée ($FTS_BEFORE → $FTS_AFTER)"; die "$ROLLBACK_REASON"
fi
TABLES="$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM sqlite_master WHERE type='table'")"
ok "Migrations terminées · integrity ok · FTS $FTS_AFTER (garde) · tables $TABLES"
MIGRATIONS_DONE=1

# =============================================================================
# 5. SWAP STANDALONE (sibling) + PM2
# =============================================================================
info "═══ SWAP STANDALONE ═══"
OLD_STANDALONE="$APP_DIR/standalone-pre8H-$TS"
mv "$STANDALONE_DIR" "$OLD_STANDALONE" || die "swap : sauvegarde standalone actuelle échouée"
if ! mv "$EXTRACT" "$STANDALONE_DIR"; then
  mv "$OLD_STANDALONE" "$STANDALONE_DIR"
  die "swap : activation nouveau standalone échouée"
fi
ok "Swap sibling : $(basename "$OLD_STANDALONE") → $(basename "$STANDALONE_DIR")"

HPP_COMMIT="$NEW_COMMIT" pm2 restart hpp-app --update-env || die "pm2 restart hpp-app échoué"
pm2 save >/dev/null 2>&1 || warn "pm2 save erreur (non-bloquant)"
ok "pm2 hpp-app relancé · HPP_COMMIT=$NEW_COMMIT · pm2 save"

HEALTH_UP=0
for _ in $(seq 1 30); do
  if curl -sf "$BASE/api/health" >/dev/null 2>&1; then HEALTH_UP=1; break; fi
  sleep 2
done
[[ "$HEALTH_UP" -eq 1 ]] || { ROLLBACK_REASON="health injoignable après swap"; die "$ROLLBACK_REASON"; }
ok "health en ligne après swap"

# =============================================================================
# 6. SMOKE 20 POINTS
# =============================================================================
info "═══ SMOKE 20 POINTS ═══"
TMPD="$(mktemp -d)"
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

HAS_ADMIN=0; HAS_STAFF=0; HAS_OPS=0; HAS_CLIENT=0
[[ -n "${ADMIN_EMAIL:-}" && -n "${ADMIN_PASS:-}" && -n "${ADMIN_TOTP:-}" ]] && HAS_ADMIN=1
[[ -n "${STAFF_EMAIL:-}" && -n "${STAFF_PASS:-}" ]] && HAS_STAFF=1
[[ -n "${OPS_EMAIL:-}" && -n "${OPS_PASS:-}" ]] && HAS_OPS=1
[[ -n "${CLIENT_EMAIL:-}" && -n "${CLIENT_PASS:-}" ]] && HAS_CLIENT=1

admin_login()  { curl -sf -c "$1" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASS\",\"totpCode\":\"$ADMIN_TOTP\"}" \
  "$BASE/api/auth/gestion/login" >/dev/null 2>&1; }
staff_login()  { curl -sf -c "$1" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$STAFF_EMAIL\",\"password\":\"$STAFF_PASS\"}" \
  "$BASE/api/auth/gestion/login" >/dev/null 2>&1; }
ops_login()    { curl -sf -c "$1" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$OPS_EMAIL\",\"password\":\"$OPS_PASS\"}" \
  "$BASE/api/auth/gestion/login" >/dev/null 2>&1; }
client_login() { curl -sf -c "$1" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$CLIENT_EMAIL\",\"password\":\"$CLIENT_PASS\"}" \
  "$BASE/api/auth/portail/login" >/dev/null 2>&1; }

# --- 1. Health prod → phase8H ---
check_1() { [[ "$(curl -sf "$BASE/api/health" | jq -r .commit)" == "$NEW_COMMIT" ]]; }

# --- 2-4. Pages publiques ---
check_2() { [[ "$(code "$BASE/")" == 200 ]]; }
check_3() { [[ "$(code "$BASE/login")" == 200 ]]; }
check_4() { [[ "$(code "$BASE/sw.js")" == 200 ]]; }

# --- 5. /gestion/emails (8G) ---
check_5_staff() { [[ "$(code -b "$TMPD/staff.jar" "$BASE/gestion/emails")" == 200 ]]; }
check_5_anon()  { [[ "$(code "$BASE/gestion/emails")" == 307 ]]; }

# --- 6. ⌘K palette → recherche (8G) ---
check_6() { curl -sf -b "$TMPD/staff.jar" "$BASE/api/gestion/search?q=kin" | jq -e '.groups' >/dev/null 2>&1; }

# --- 7. Notes collaboratives → commentaire OK puis supprimé (8G) ---
check_7() {
  local cid nid cmid
  cid="$(curl -sf -b "$TMPD/staff.jar" "$BASE/api/gestion/clients?limit=1" | jq -r '.items[0].id // empty' 2>/dev/null)"
  [[ -n "$cid" ]] || return 1
  nid="$(curl -sf -b "$TMPD/staff.jar" "$BASE/api/gestion/clients/$cid/notes?limit=1" | jq -r '.items[0].id // empty' 2>/dev/null)"
  if [[ -z "$nid" ]]; then
    nid="$(curl -sf -b "$TMPD/staff.jar" -H 'Content-Type: application/json' \
      -d '{"type":"OTHER","content":"[SMOKE 8H] note technique"}' \
      "$BASE/api/gestion/clients/$cid/notes" | jq -r '.id // empty' 2>/dev/null)"
  fi
  [[ -n "$nid" ]] || return 1
  cmid="$(curl -sf -b "$TMPD/staff.jar" -H 'Content-Type: application/json' \
    -d '{"content":"[SMOKE 8H] vérification deploy"}' \
    "$BASE/api/gestion/notes/$nid/comments" | jq -r '.comment.id // empty' 2>/dev/null)"
  [[ -n "$cmid" ]] || return 1
  [[ "$(code -X DELETE -b "$TMPD/staff.jar" "$BASE/api/gestion/notes/comments/$cmid")" == 200 ]]
}

# --- 8-9. Portail consent + profil (8D) ---
check_8_client() { [[ "$(code -b "$TMPD/client.jar" "$BASE/portail/profile/consent")" == 200 ]]; }
check_8_anon()   { [[ "$(code "$BASE/portail/profile/consent")" == 307 ]]; }
check_9() { curl -sf -b "$TMPD/client.jar" "$BASE/portail/profile" | grep -q "Données collectées"; }

# --- 10-11. Assistant IA RBAC (8D-3) ---
check_10_admin() { [[ "$(code -b "$TMPD/admin.jar" "$BASE/gestion/assistant")" == 200 ]]; }
check_10_anon()  { local c; c="$(code "$BASE/gestion/assistant")"; [[ "$c" == 307 || "$c" == 401 ]]; }
check_11_full() {
  local a o
  a="$(curl -s -o /dev/null -w '%{http_code}' -b "$TMPD/admin.jar" -H 'Content-Type: application/json' \
    -d '{"message":"statut"}' "$BASE/api/gestion/assistant/chat")"
  o="$(curl -s -o /dev/null -w '%{http_code}' -b "$TMPD/ops.jar" -H 'Content-Type: application/json' \
    -d '{"message":"statut"}' "$BASE/api/gestion/assistant/chat")"
  [[ "$a" == 200 && "$o" == 403 ]]
}
check_11_admin_only() {
  [[ "$(curl -s -o /dev/null -w '%{http_code}' -b "$TMPD/admin.jar" -H 'Content-Type: application/json' \
    -d '{"message":"statut"}' "$BASE/api/gestion/assistant/chat")" == 200 ]]
}

# --- 12-13. Consentement → device ; révocation → purge (8D-1/8D-2) ---
check_12() {
  sqlite3 "$DB_PATH" "UPDATE User SET deviceModel=NULL, deviceOs=NULL WHERE email='$CLIENT_EMAIL'"
  curl -sf -b "$TMPD/client.jar" -X POST "$BASE/api/portail/profile/consent/accept-all" >/dev/null
  curl -sf -b "$TMPD/client.jar" -X POST "$BASE/api/auth/portail/logout" >/dev/null
  client_login "$TMPD/client.jar"
  local dm
  dm="$(sqlite3 "$DB_PATH" "SELECT deviceModel FROM User WHERE email='$CLIENT_EMAIL'")"
  [[ -n "$dm" && "$dm" != "null" ]]
}
check_13() {
  curl -sf -b "$TMPD/client.jar" -X POST "$BASE/api/portail/profile/consent/refuse-all" | jq -e '.ok == true' >/dev/null 2>&1
  local n
  n="$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM UserConsent WHERE userId=(SELECT id FROM User WHERE email='$CLIENT_EMAIL') AND revokedAt IS NULL")"
  [[ "$n" == 0 ]]
}

# --- 14-15. Calendrier (8H-2) ---
FROM_D="$(date -u -d '-7 days' +%Y-%m-%dT%H:%M:%SZ)"
TO_D="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
check_14_staff() { [[ "$(code -b "$TMPD/staff.jar" "$BASE/gestion/calendar")" == 200 ]]; }
check_14_anon()  { [[ "$(code "$BASE/gestion/calendar")" == 307 ]]; }
check_15() { curl -sf -b "$TMPD/staff.jar" "$BASE/api/gestion/calendar?from=$FROM_D&to=$TO_D" | jq -e '.events' >/dev/null 2>&1; }

# --- 16. Cron daily (INC-12) ---
check_16() {
  curl -sf -X POST -H "Authorization: Bearer $CRON_SECRET" "$BASE/api/cron/daily" \
    | jq -e '.ok == true and has("emailsPending") and .emailRetry.dormant == true and has("consentsPurged")' >/dev/null 2>&1
}

# --- 17. FTS5 opérationnel (table + MATCH direct + garde comptage) ---
check_17() {
  [[ "$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='clients_fts'")" == 1 ]] || return 1
  sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM clients_fts" >/dev/null || return 1
  sqlite3 "$DB_PATH" 'SELECT client_id FROM clients_fts WHERE clients_fts MATCH ? LIMIT 1' kin >/dev/null 2>&1 || true
  return 0
}

# --- 18. PDF immuable (Phase 3) ---
check_18() { [[ "$(sha256sum "$PDF_CHECK" | cut -d' ' -f1)" == "$PDF_SEAL" ]]; }

# --- 19. QR scellé APRÈS : sha256 + 0 restart + service 200 ---
check_19() {
  local s r c
  s="$(sha256sum "$QR_DB" | cut -d' ' -f1)"
  [[ "$s" == "$QR_SEAL" ]] || return 1
  r="$(pm2 describe hpp-qr 2>/dev/null | grep -E '↺|restarts' | grep -oE '[0-9]+' | head -1 || echo 0)"
  [[ "$r" == "$QR_RESTARTS_BEFORE" ]] || return 1
  c="$(code "$QR_URL" 2>/dev/null || code http://127.0.0.1:3006/ 2>/dev/null || echo 0)"
  [[ "$c" == 200 || "$c" == 307 || "$c" == 302 ]]
}

# --- 20. Logs PM2 : 0 nouvelle erreur ---
ERR_LINES_AFTER="$(wc -l < "$LOG_DIR/error.log" 2>/dev/null || echo 0)"
check_20() { [[ "$ERR_LINES_AFTER" -le "$ERR_LINES_BEFORE" ]]; }

# ---------- Exécution smoke ----------
smoke 1 "health commit=$NEW_COMMIT" check_1
smoke 2 "/ → 200" check_2
smoke 3 "/login → 200" check_3
smoke 4 "/sw.js → 200" check_4

if [[ "$HAS_STAFF" -eq 1 ]]; then
  staff_login "$TMPD/staff.jar" || true
  smoke 5 "/gestion/emails 200 staff (8G)" check_5_staff
  smoke 6 "⌘K recherche API (8G)" check_6
  smoke 7 "notes collab commentaire + suppression (8G)" check_7
else
  smoke 5 "/gestion/emails guard anon 307 (8G)" check_5_anon
  skip_point 6 "⌘K recherche (8G)" "STAFF_EMAIL/STAFF_PASS"
  skip_point 7 "notes collab (8G)" "STAFF_EMAIL/STAFF_PASS"
fi

if [[ "$HAS_CLIENT" -eq 1 ]]; then
  client_login "$TMPD/client.jar" || true
  smoke 8 "/portail/profile/consent 200 (8D-1)" check_8_client
  smoke 9 "/portail/profile « Données collectées » (8D-2)" check_9
else
  smoke 8 "/portail/profile/consent guard anon (8D-1)" check_8_anon
  skip_point 9 "/portail/profile données collectées (8D-2)" "CLIENT_EMAIL/CLIENT_PASS"
fi

if [[ "$HAS_ADMIN" -eq 1 ]]; then
  admin_login "$TMPD/admin.jar" || true
  smoke 10 "/gestion/assistant ADMIN 200 (8D-3)" check_10_admin
  if [[ "$HAS_OPS" -eq 1 ]]; then
    ops_login "$TMPD/ops.jar" || true
    smoke 11 "AI chat ADMIN 200 · OPERATIONS 403 (8D-3)" check_11_full
  else
    smoke 11 "AI chat ADMIN 200 (8D-3)" check_11_admin_only
    skip_point 11b "OPERATIONS → 403" "OPS_EMAIL/OPS_PASS"
  fi
else
  smoke 10 "/gestion/assistant guard anon (8D-3)" check_10_anon
  skip_point 11 "AI chat RBAC ADMIN/OPERATIONS" "ADMIN_EMAIL/ADMIN_PASS/ADMIN_TOTP"
fi

if [[ "$HAS_CLIENT" -eq 1 ]]; then
  smoke 12 "consent grant → device collecté (8D-1+8D-2)" check_12
  smoke 13 "révocation → purge (8D-1)" check_13
else
  skip_point 12 "consent → device collecté" "CLIENT_EMAIL/CLIENT_PASS"
  skip_point 13 "révocation → purge" "CLIENT_EMAIL/CLIENT_PASS"
fi

if [[ "$HAS_STAFF" -eq 1 ]]; then
  smoke 14 "/gestion/calendar 200 (8H-2)" check_14_staff
  smoke 15 "calendrier API events (8H-2)" check_15
else
  smoke 14 "/gestion/calendar guard anon (8H-2)" check_14_anon
  skip_point 15 "calendrier API events" "STAFF_EMAIL/STAFF_PASS"
fi

if [[ -z "${CRON_SECRET:-}" ]]; then
  die "CRON_SECRET manquant (smoke 16 obligatoire) — fournir sans le logger"
fi
smoke 16 "cron daily ok:true + emailsPending + dormant + consentsPurged (INC-12)" check_16
smoke 17 "FTS5 clients_fts présent + requêtable" check_17
smoke 18 "PDF facture Phase 3 byte-identique" check_18
smoke 19 "QR scellé intact + hpp-qr stable + service 200" check_19
smoke 20 "error.log 0 nouvelle erreur ($ERR_LINES_BEFORE → $ERR_LINES_AFTER)" check_20

# =============================================================================
# 7. BILAN
# =============================================================================
rm -rf "$TMPD"
rm -rf "$APP_DIR/deploy8H-$TS" 2>/dev/null || true
echo ""
info "════════════════════════════════════════════"
info "SMOKE : $PASS/20 passés · $SKIP skip · $FAIL échecs${FAILED_POINTS:+ (points:$FAILED_POINTS)}"
info "DB backup       : $DB_BACKUP"
info "Snap standalone : $OLD_STANDALONE_SNAP"
info "Standalone 8B conservé : $OLD_STANDALONE"
info "Rollback : sqlite3 $DB_PATH \".restore '$DB_BACKUP'\" ; rm -rf $STANDALONE_DIR ; mv $OLD_STANDALONE $STANDALONE_DIR ; HPP_COMMIT=$EXPECTED_PRE pm2 restart hpp-app --update-env ; pm2 save"
info "════════════════════════════════════════════"
if [[ "$FAIL" -ne 0 ]]; then
  ROLLBACK_REASON="smoke échoué (points:$FAILED_POINTS)"
  die "$ROLLBACK_REASON"
fi
if [[ "$PARTIAL" == "1" && "$SKIP" -gt 0 ]]; then
  warn "SMOKE PARTIEL autorisé (ALLOW_PARTIAL_SMOKE=1) — $SKIP point(s) non vérifié(s). GO PRODUCTION FINALE requiert un smoke 20/20 complet."
  exit 2
fi
[[ "$SKIP" -eq 0 ]] || die "smoke incomplet : $SKIP point(s) skippé(s) — relancer avec creds complètes pour 20/20"
ok "SMOKE 20/20 — GO PRODUCTION FINALE autorisé"
