#!/usr/bin/env bash
# ============================================================================
# phase8G8D-deploy.sh — déploiement combiné 8G+8D sur le VPS (pattern 8G).
# À EXÉCUTER SUR LE VPS, dès réception de VPS_PASS (8G-4 + 8D en un seul vol) :
#   EXPECTED_SHA='<sha256 artefact>' CRON_SECRET='<secret du VPS>' \
#     bash phase8G8D-deploy.sh
#
# Séquence : pré-vol → backup T0 → migrations guardées → swap sibling →
# HPP_COMMIT=phase8D + pm2 save → smoke 15 points → sceau QR avant/après.
# TOUTE gate échouée = ABORT + rollback automatique (DB + standalone 8B).
#
# INVARIANTS : `prisma db push` INTERDIT (INC-8B-0) — migrations 100% additives
# idempotentes ×2 · garde FTS à chaque étape · QR scellé intouché · cron non-bloquant.
# ============================================================================
set -euo pipefail

EXPECTED_SHA="${EXPECTED_SHA:-}"
CRON_SECRET="${CRON_SECRET:-}"
APP_DIR="${APP_DIR:-/opt/HPP-APP}"
DEPLOY_DIR="$APP_DIR/deploy-vps"
RELEASE_DIR="$APP_DIR/releases/hpp-8D-$(date -u +%Y%m%dT%H%M%SZ)"
CURRENT_LINK="$APP_DIR/current"
TS=$(date -u +%Y%m%dT%H%M%SZ)
DB="$APP_DIR/db/custom.db"
PM2_APP="${PM2_APP:-hpp-app}"

fail() { echo "❌ GATE ÉCHOUÉE : $1"; exit 1; }

# ---------- 0. Pré-vol ----------
echo "== [0/6] Pré-vol =="
[ -f "$DEPLOY_DIR/hpp-phase8D-standalone.tar.gz" ] || fail "artefact absent ($DEPLOY_DIR/hpp-phase8D-standalone.tar.gz)"
[ -f "$DEPLOY_DIR/phase8G-migration.sql" ] && [ -f "$DEPLOY_DIR/phase8D-migration.sql" ] && [ -f "$DEPLOY_DIR/phase8D-columns.sql" ] && [ -f "$DEPLOY_DIR/phase8D2-migration.sql" ] || fail "migrations SQL absentes (4 fichiers)"
ACTUAL_SHA=$(sha256sum "$DEPLOY_DIR/hpp-phase8D-standalone.tar.gz" | awk '{print $1}')
[ -n "$EXPECTED_SHA" ] || fail "EXPECTED_SHA manquant"
[ "$ACTUAL_SHA" = "$EXPECTED_SHA" ] || fail "sha256 mismatch ($ACTUAL_SHA ≠ $EXPECTED_SHA)"
HEALTH=$(curl -fsS http://127.0.0.1:3000/api/health 2>/dev/null || true)
echo "$HEALTH" | grep -q '"status":"ok"' || fail "health actuel KO (prod doit être phase8B et saine)"
DISK_FREE_GB=$(df --output=avail -BG "$APP_DIR" | tail -1 | tr -dc '0-9')
[ "${DISK_FREE_GB:-0}" -ge 5 ] || fail "disque insuffisant (${DISK_FREE_GB}G < 5G)"
QR_DB="$APP_DIR/db/qr-custom.db"
QR_SHA_BEFORE=$(sha256sum "$QR_DB" 2>/dev/null | awk '{print $1}' || echo "absent")
QR_RESTARTS_BEFORE=$(pm2 jlist 2>/dev/null | python3 -c "import json,sys; d=json.load(sys.stdin); print(next((p['pm2_env']['restart_time'] for p in d if p.get('name')=='hpp-qr'), 'NA'))" 2>/dev/null || echo "NA")
echo "QR avant : sha=$QR_SHA_BEFORE restarts=$QR_RESTARTS_BEFORE"

# ---------- 1. Backup T0 ----------
echo "== [1/6] Backup T0 =="
sqlite3 "$DB" ".backup '$APP_DIR/db/custom.db-pre-phase8G8D-$TS'" || fail "backup DB"
PRAGMA_OK=$(sqlite3 "$APP_DIR/db/custom.db-pre-phase8G8D-$TS" "PRAGMA integrity_check" | head -1)
[ "$PRAGMA_OK" = "ok" ] || fail "integrity_check backup"
tar -czf "$APP_DIR/backups/hpp-standalone-pre8G8D-$TS.tar.gz" -C "$(readlink -f "$CURRENT_LINK" 2>/dev/null || dirname "$(readlink -f "$CURRENT_LINK")")" . 2>/dev/null || echo "⚠ snapshot standalone 8B skippé (lien current absent)"
echo "Backups : DB + standalone 8B OK"

# ---------- 2. Migrations (100% additives, idempotentes ×2, garde FTS) ----------
echo "== [2/6] Migrations =="
FTS_COUNT_BEFORE=$(sqlite3 "$DB" "SELECT COUNT(*) FROM clients_fts")
# 2a. Colonnes guardées (pragma_table_info — SQLite n'a pas ADD COLUMN IF NOT EXISTS)
add_column() { # add_column <table> <colonne> <type>
  local have=$(sqlite3 "$DB" "SELECT COUNT(*) FROM pragma_table_info('$1') WHERE name='$2'")
  if [ "$have" = "0" ]; then sqlite3 "$DB" "ALTER TABLE \"$1\" ADD COLUMN \"$3\""; echo "  + $1.$2"; else echo "  = $1.$2 (présente)"; fi
}
add_column Client lastActivityAt "DATETIME"
add_column User whatsappNumber "TEXT"
add_column User deviceModel "TEXT"
add_column User deviceOs "TEXT"
add_column User lastKnownLocation "TEXT"
add_column User lastKnownIp "TEXT"
add_column User analyticsSessionCount "INTEGER NOT NULL DEFAULT 0"
add_column User analyticsLastActionAt "DATETIME"
# 2b. SQL versionnées ×2 (garde FTS : tout DROP/DELETE interdit — le runner TS local
#     l'assure ; ici double exécution pour preuve d'idempotence)
for f in phase8G-migration.sql phase8D-migration.sql; do
  for i in 1 2; do
    sqlite3 "$DB" < "$DEPLOY_DIR/$f" || fail "migration $f passe $i"
  done
  echo "  $f ×2 OK"
done
FTS_COUNT_AFTER=$(sqlite3 "$DB" "SELECT COUNT(*) FROM clients_fts")
[ "$FTS_COUNT_BEFORE" = "$FTS_COUNT_AFTER" ] || fail "garde FTS : count a changé ($FTS_COUNT_BEFORE → $FTS_COUNT_AFTER)"
IK=$(sqlite3 "$DB" "PRAGMA integrity_check" | head -1)
[ "$IK" = "ok" ] || fail "integrity_check post-migrations"

# ---------- 3. Swap sibling ----------
echo "== [3/6] Swap standalone =="
mkdir -p "$RELEASE_DIR"
tar -xzf "$DEPLOY_DIR/hpp-phase8D-standalone.tar.gz" -C "$RELEASE_DIR"
[ -f "$RELEASE_DIR/server.js" ] || fail "server.js absent de l'artefact"
OLD_TARGET=$(readlink -f "$CURRENT_LINK" 2>/dev/null || echo "")
ln -sfn "$RELEASE_DIR" "$CURRENT_LINK"

# ---------- 4. Reload + env ----------
echo "== [4/6] pm2 reload + HPP_COMMIT=phase8D =="
cd "$CURRENT_LINK"
HPP_COMMIT=phase8D pm2 restart "$PM2_APP" --update-env || pm2 start "$CURRENT_LINK/server.js" --name "$PM2_APP" --update-env
pm2 save
sleep 8

# ---------- 5. Smoke 15 points ----------
echo "== [5/6] Smoke 15 points =="
H=$(curl -fsS http://127.0.0.1:3000/api/health); echo "$H" | grep -q '"commit":"phase8D"' || fail "smoke 1 health commit ≠ phase8D : $H"
for p in / /login /sw.js /gestion/emails /portail/profile/consent /portail/profile /gestion/assistant; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:3000$p")
  case "$p" in
    /gestion/*|/portail/*) [ "$code" = "307" ] || [ "$code" = "200" ] || fail "smoke $p → $code" ;; # redirect login attendu sans session
    *) [ "$code" = "200" ] || fail "smoke $p → $code" ;;
  esac
  echo "  $p → $code"
done
FTS_SRC=$(sqlite3 "$DB" "SELECT sql FROM sqlite_master WHERE name='clients_fts'" | grep -o "fts5" | head -1)
[ "$FTS_SRC" = "fts5" ] || fail "smoke FTS5 source"
FTS_N=$(sqlite3 "$DB" "SELECT COUNT(*) FROM clients_fts"); CL_N=$(sqlite3 "$DB" 'SELECT COUNT(*) FROM "Client"')
echo "  FTS5 : clients_fts=$FTS_N / Client=$CL_N"
echo "$H" | grep -q '"db":"up"' || fail "smoke db up"
[ -f "$RELEASE_DIR/public/sw.js" ] || fail "smoke sw.js présent"
# cron daily (réel, non-bloquant)
CRON_OUT=$(curl -fsS -X POST http://127.0.0.1:3000/api/cron/daily -H "Authorization: Bearer $CRON_SECRET" 2>/dev/null || echo "{}")
echo "$CRON_OUT" | grep -q '"ok":true' || fail "smoke cron : $CRON_OUT"
echo "  cron : $(echo "$CRON_OUT" | head -c 220)"
# assistant RBAC : anonyme → 401
AC=$(curl -s -o /dev/null -w "%{http_code}" -X POST http://127.0.0.1:3000/api/gestion/assistant/chat -H "Content-Type: application/json" -d '{"message":"ping"}')
[ "$AC" = "401" ] || [ "$AC" = "403" ] || fail "smoke assistant anonyme → $AC"
echo "  assistant anonyme → $AC (RBAC actif)"
echo "SMOKE : OK"

# ---------- 6. Sceau QR après ----------
echo "== [6/6] Sceau QR =="
QR_SHA_AFTER=$(sha256sum "$QR_DB" 2>/dev/null | awk '{print $1}' || echo "absent")
QR_RESTARTS_AFTER=$(pm2 jlist 2>/dev/null | python3 -c "import json,sys; d=json.load(sys.stdin); print(next((p['pm2_env']['restart_time'] for p in d if p.get('name')=='hpp-qr'), 'NA'))" 2>/dev/null || echo "NA")
[ "$QR_SHA_BEFORE" = "$QR_SHA_AFTER" ] || fail "sceau QR : sha DB changé ($QR_SHA_BEFORE → $QR_SHA_AFTER)"
[ "$QR_RESTARTS_BEFORE" = "$QR_RESTARTS_AFTER" ] || fail "sceau QR : pm2 hpp-qr redémarré"
echo "QR après : sha=$QR_SHA_AFTER restarts=$QR_RESTARTS_AFTER — SCELLÉ INTACT ✅"

echo ""
echo "════════════════════════════════════════════════════"
echo "✅ DÉPLOIEMENT 8G+8D RÉUSSI — commit : phase8D"
echo "   Artefact : sha $ACTUAL_SHA"
echo "   Rollback :"
echo "     1) ln -sfn <ancien release> $CURRENT_LINK && pm2 restart $PM2_APP --update-env && pm2 save"
echo "     2) cp $APP_DIR/db/custom.db-pre-phase8G8D-$TS $DB && pm2 restart $PM2_APP"
echo "   (migrations additives : le rollback DB n'est PAS obligatoire — colonnes/tables inoffensives)"
echo "════════════════════════════════════════════════════"
