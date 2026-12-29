#!/usr/bin/env bash
# ============================================================================
# PHASE 8G — DÉPLOIEMENT PRODUCTION hpph.net (pattern 8E/8F éprouvé)
# cwd hpp-app = /opt/HPP-APP/.next/standalone (PORT 3008)
# Usage SUR le VPS : EXPECTED_SHA='<sha256 artefact>' CRON_SECRET='<secret prod>' \
#                    bash phase8G-deploy.sh
# Prérequis : tarball hpp-phase8G-*-standalone.tar.gz + phase8G-migration.sql
#             dans /opt/HPP-APP/deploy-vps/
# Sécurité : tout gate en échec = ABORT avant l'étape destructive suivante.
#            Migration 100% ADDITIVE (3 tables + index + triggers note_8g_*),
#            AUCUN DROP/DELETE — INVARIANT INC-8B-0 (`db push` INTERDIT respecté).
#            Garde FTS : clients_fts vérifié AVANT et APRÈS.
#            QR scellé vérifié AVANT et APRÈS. pm2 save persiste.
# ============================================================================
set -euo pipefail

APP_ROOT="/opt/HPP-APP"
DB="$APP_ROOT/db/custom.db"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
LOG="/tmp/hpp8g-deploy-$TS.log"
MIG="$APP_ROOT/deploy-vps/phase8G-migration.sql"
QR_DB="/opt/HPP-QR/data/hpp.db"
EXPECTED_SHA="${EXPECTED_SHA:-}"
CRON_SECRET="${CRON_SECRET:-}"

log(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$LOG"; }
gate(){ if eval "$2"; then log "GATE-OK  $1"; else log "GATE-FAIL $1 — ABORT"; exit 1; fi; }

log "=== PHASE 8G DEPLOY START ($TS) ==="

# --- PRE-FLIGHT -------------------------------------------------------------
gate "DB prod présente"          "[ -f '$DB' ]"
gate "Migration 8G présente"     "[ -f '$MIG' ]"
gate "garde FTS : migration sans DROP/DELETE clients_fts" "! grep -qE 'DROP[[:space:]]+(TABLE|TRIGGER|INDEX)|DELETE[[:space:]]+FROM[[:space:]]+clients_fts' '$MIG'"
TARBALL="$(ls -1t $APP_ROOT/deploy-vps/hpp-phase8G-*-standalone.tar.gz 2>/dev/null | head -1 || true)"
gate "Artefact tarball présent"  "[ -n '$TARBALL' ] && [ -f '$TARBALL' ]"
ART_SHA="$(sha256sum "$TARBALL" | awk '{print $1}')"
log "Artefact : $TARBALL"
log "sha256 artefact : $ART_SHA"
if [ -n "$EXPECTED_SHA" ]; then
  gate "sha256 artefact = attendu" "[ '$ART_SHA' = '$EXPECTED_SHA' ]"
fi
command -v sqlite3 >/dev/null && log "sqlite3 OK"
command -v pm2 >/dev/null && log "pm2 OK"
FREE_GB=$(df --output=avail -BG "$APP_ROOT" | tail -1 | tr -dc '0-9')
log "Disque libre : ${FREE_GB} Go"
gate "disque ≥ 5 Go libre" "[ '$FREE_GB' -ge 5 ]"

# --- ÉTAPE 0 : SCEAU QR AVANT -----------------------------------------------
QR_SEAL_BEFORE="$(sha256sum "$QR_DB" | awk '{print $1}')"
log "QR seal AVANT : $QR_SEAL_BEFORE"
QR_RST_BEFORE="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-qr').pm2_env.restart_time)")"
log "hpp-qr avant : restarts=$QR_RST_BEFORE"

# --- ÉTAPE 1 : BACKUP DB T0 (cp + snapshot .backup — double ceinture) -------
BACKUP="$APP_ROOT/db/custom.db-pre-phase8G-$TS"
cp "$DB" "$BACKUP"
log "Backup T0 : $BACKUP ($(stat -c%s "$BACKUP") octets)"
INTEG="$(sqlite3 "$BACKUP" 'PRAGMA integrity_check;')"
gate "integrity_check backup = ok" "[ '$INTEG' = 'ok' ]"
SNAP="$APP_ROOT/db/custom.db-pre-phase8G-$TS.snapshot"
sqlite3 "$DB" ".backup '$SNAP'"
gate "snapshot .backup quick_check = ok" "[ \"\$(sqlite3 '$SNAP' 'PRAGMA quick_check;')\" = 'ok' ]"
sqlite3 "$SNAP" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8g-fk-pre-$TS.txt"
log "FK violations pré-migration : $(wc -l < "/tmp/hpp8g-fk-pre-$TS.txt" | tr -dc ' ') (baseline documentée)"
FC_BEFORE="$(sqlite3 "$SNAP" 'SELECT COUNT(*) FROM clients_fts;' 2>/dev/null || echo 'n/a')"
CC_BEFORE="$(sqlite3 "$SNAP" 'SELECT COUNT(*) FROM "Client";')"
log "Baseline FTS (T0) : clients_fts=$FC_BEFORE / Client=$CC_BEFORE"

# --- ÉTAPE 2 : MIGRATION ADDITIVE 8G -----------------------------------------
ALREADY="$(sqlite3 "$DB" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('EmailLog','NoteComment','NoteReaction');")"
if [ "$ALREADY" = "3" ]; then
  log "Tables 8G déjà présentes — migration idempotente re-exécutée sans effet"
fi
sqlite3 "$DB" < "$MIG"
log "Migration 8G appliquée (IF NOT EXISTS — idempotent)"
gate "integrity_check post-migration = ok" "[ \"\$(sqlite3 '$DB' 'PRAGMA integrity_check;')\" = 'ok' ]"
sqlite3 "$DB" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8g-fk-post-$TS.txt"
FK_NEW="$(comm -13 "/tmp/hpp8g-fk-pre-$TS.txt" "/tmp/hpp8g-fk-post-$TS.txt" | wc -l | tr -dc ' ')"
FK_TOTAL="$(wc -l < "/tmp/hpp8g-fk-post-$TS.txt" | tr -dc ' ')"
log "FK violations : total=$FK_TOTAL nouvelles=$FK_NEW"
gate "foreign_key_check = 0 violation NOUVELLE" "[ '$FK_NEW' = '0' ]"
TB="$(sqlite3 "$DB" "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('EmailLog','NoteComment','NoteReaction') ORDER BY name;" | tr '\n' ',')"
gate "tables 8G présentes" "[ '$TB' = 'EmailLog,NoteComment,NoteReaction,' ]"
IDXC="$(sqlite3 "$DB" "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND (name LIKE 'EmailLog%' OR name LIKE 'NoteComment%' OR name LIKE 'NoteReaction%');")"
gate "index 8G créés" "[ '$IDXC' -ge 7 ]"
TRG="$(sqlite3 "$DB" "SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name LIKE 'note_8g_%';")"
gate "2 triggers note_8g_* créés" "[ '$TRG' = '2' ]"
E1="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM EmailLog;')"
N1="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM NoteComment;')"
R1="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM NoteReaction;')"
log "Comptages 8G : EmailLog=$E1 NoteComment=$N1 NoteReaction=$R1"
gate "tables 8G vides (neuves)" "[ '$E1' = '0' ] && [ '$N1' = '0' ] && [ '$R1' = '0' ]"
# GARDE FTS (INC-8B-0) : clients_fts inchangé
FC_AFTER="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM clients_fts;')"
CC_AFTER="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM "Client";')"
log "Garde FTS après migration : clients_fts=$FC_AFTER / Client=$CC_AFTER"
gate "FTS intact (count inchangé)" "[ '$FC_AFTER' = '$FC_BEFORE' ]"
FTSMATCH="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM clients_fts f JOIN "Client" c ON c.id = f.client_id LIMIT 1;' 2>/dev/null || echo ERR)"
gate "JOIN clients_fts fonctionne (table virtuelle intacte)" "[ '$FTSMATCH' != 'ERR' ]"
# Idempotence : re-exécution ×2 sans erreur
sqlite3 "$DB" < "$MIG"
gate "migration idempotente ×2" "[ \"\$(sqlite3 '$DB' 'PRAGMA integrity_check;')\" = 'ok' ]"

# --- ÉTAPE 3 : SWAP STANDALONE (sibling, pattern 8A/8C/8E/8F) -----------------
APP_CWD="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.pm_cwd)")"
APP_PORT="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.env.PORT||'3000')")"
log "hpp-app cwd : $APP_CWD | port : $APP_PORT"
BAK_TAR="/tmp/hpp-standalone-pre8G-$TS.tar.gz"
tar -czf "$BAK_TAR" -C "$APP_CWD" \
  --exclude='db' --exclude='uploads' --exclude='invoices' --exclude='logs' \
  --exclude='deploy-vps' --exclude='node_modules/.cache' . || true
gate "backup tar standalone créé" "[ -f '$BAK_TAR' ] && [ \$(stat -c%s '$BAK_TAR') -gt 1000000 ]"
log "Backup standalone : $(du -h "$BAK_TAR" | awk '{print $1}')"

PARENT="$(dirname "$APP_CWD")"
STAGE="$PARENT/hpp8g-staging-$TS"
rm -rf "$STAGE" && mkdir -p "$STAGE"
tar -xzf "$TARBALL" -C "$STAGE"
gate "server.js dans staging"          "[ -f '$STAGE/server.js' ]"
gate "BUILD_ID staging"                "[ -f '$STAGE/.next-prod/BUILD_ID' ]"
gate "routes 8G — emails (send/log/retry)" "[ -f '$STAGE/.next-prod/server/app/api/gestion/emails/send/route.js' ] && [ -f '$STAGE/.next-prod/server/app/api/gestion/emails/log/route.js' ] && [ -f '$STAGE/.next-prod/server/app/api/gestion/emails/[id]/retry/route.js' ]"
gate "route search 8G"                 "[ -f '$STAGE/.next-prod/server/app/api/gestion/search/route.js' ]"
gate "routes 8G — notes collab"        "[ -f '$STAGE/.next-prod/server/app/api/gestion/notes/[id]/comments/route.js' ] && [ -f '$STAGE/.next-prod/server/app/api/gestion/notes/comments/[commentId]/route.js' ] && [ -f '$STAGE/.next-prod/server/app/api/gestion/notes/comments/[commentId]/reactions/[emoji]/route.js' ]"
gate "page emails 8G"                  "[ -f '$STAGE/.next-prod/server/app/gestion/emails/page.js' ]"
gate "prisma client 8G"                "grep -q 'EmailLog' '$STAGE/node_modules/.prisma/client/index.js' && grep -q 'NoteReaction' '$STAGE/node_modules/.prisma/client/index.js'"
gate "nodemailer embarqué"             "[ -d '$STAGE/node_modules/nodemailer' ]"
gate "statics présents"                "[ -d '$STAGE/.next-prod/static/chunks' ]"
gate "SECRET-SCAN : .env ABSENT"       "[ ! -e '$STAGE/.env' ]"
for p in db uploads invoices logs deploy-vps; do
  if [ -e "$APP_CWD/$p" ] && [ ! -e "$STAGE/$p" ]; then
    cp -a "$APP_CWD/$p" "$STAGE/$p"
    log "Chemin protégé reporté : $p"
  fi
done

pm2 stop hpp-app >/dev/null 2>&1 || true
OLD="$PARENT/hpp-standalone-pre8G-$TS"
mv "$APP_CWD" "$OLD" && mv "$STAGE" "$APP_CWD"
log "Swap effectué — ancien conservé : $OLD"

# --- ÉTAPE 4 : HPP_COMMIT=phase8G PERSISTÉ (ecosystem + pm2 save) -------------
sed -i "s/HPP_COMMIT: 'phase8B'/HPP_COMMIT: 'phase8G'/" "$APP_ROOT/ecosystem.config.cjs" || true
sed -i "s/HPP_COMMIT: 'phase8F'/HPP_COMMIT: 'phase8G'/" "$APP_ROOT/ecosystem.config.cjs" || true
if ! grep -q "HPP_COMMIT: 'phase8G'" "$APP_ROOT/ecosystem.config.cjs"; then
  log "GATE-FAIL bump HPP_COMMIT ecosystem — ABORT"
  exit 1
fi
log "ecosystem.config.cjs : HPP_COMMIT=phase8G persisté"
pm2 delete hpp-app >/dev/null 2>&1 || true
pm2 start "$APP_ROOT/ecosystem.config.cjs" >/dev/null 2>&1
sleep 8
pm2 save >/dev/null 2>&1
log "pm2 save effectué (env persiste aux futurs restarts daemon)"
APP_STATUS="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.status)")"
gate "hpp-app online" "[ '$APP_STATUS' = 'online' ]"

# --- ÉTAPE 5 : SMOKE TESTS (11 points 8G) --------------------------------------
H="$(curl -s --max-time 15 http://127.0.0.1:$APP_PORT/api/health)"
log "health local : $H"
gate "1. health commit=phase8G"   "echo '$H' | grep -q '\"commit\":\"phase8G\"'"
gate "1. health ok + db up"       "echo '$H' | grep -q '\"status\":\"ok\"' && echo '$H' | grep -q '\"db\":\"up\"'"
gate "2. GET / = 200"             "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/)\" = '200' ]"
gate "3. GET /login = 200"        "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/login)\" = '200' ]"
gate "4. GET /sw.js = 200"        "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/sw.js)\" = '200' ]"
gate "5. page /gestion/emails protégée anon" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/gestion/emails)\" != '200' ]"
# RBAC anonyme 8G
gate "6. anon POST /api/gestion/emails/send = 401"  "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST http://127.0.0.1:$APP_PORT/api/gestion/emails/send)\" = '401' ]"
gate "7. anon GET /api/gestion/emails/log = 401"    "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/emails/log)\" = '401' ]"
gate "8. anon GET /api/gestion/search = 401"        "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 'http://127.0.0.1:$APP_PORT/api/gestion/search?q=Marie')\" = '401' ]"
gate "9. anon POST /api/gestion/notes/x/comments = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST http://127.0.0.1:$APP_PORT/api/gestion/notes/x/comments)\" = '401' ]"
# Non-régression : FTS5 8F toujours OK + endpoints 8E/8B
gate "10. anon /api/gestion/clients/search = 401 (8F intact)" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 'http://127.0.0.1:$APP_PORT/api/gestion/clients/search?q=Marie')\" = '401' ]"
gate "10. anon /api/gestion/text-templates = 401 (8E)" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/text-templates)\" = '401' ]"
# Cron daily (INC-12) enrichi emailsPending
if [ -n "$CRON_SECRET" ]; then
  CR="$(curl -s --max-time 30 -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:$APP_PORT/api/cron/daily)"
  log "cron daily : $CR"
  gate "11. cron daily = 200 ok" "echo '$CR' | grep -q '\"ok\":true'"
  gate "11. cron enrichi emailsPending" "echo '$CR' | grep -q 'emailsPending'"
else
  log "CRON_SECRET non fourni — smoke cron à exécuter manuellement post-deploy"
fi
BC="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST http://127.0.0.1:$APP_PORT/api/auth/gestion/login -H 'Content-Type: application/json' -d '{"email":"nobody@x.zz","password":"wrongpass"}' || true)"
log "badcreds : HTTP $BC (401 attendu)"
gate "badcreds = 401" "[ '$BC' = '401' ]"

# --- ÉTAPE 6 : SCEAU QR APRÈS ---------------------------------------------------
QR_SEAL_AFTER="$(sha256sum "$QR_DB" | awk '{print $1}')"
log "QR seal APRÈS : $QR_SEAL_AFTER"
gate "QR seal inchangé" "[ '$QR_SEAL_BEFORE' = '$QR_SEAL_AFTER' ]"
QR_RST_AFTER="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-qr').pm2_env.restart_time)")"
gate "hpp-qr restarts inchangés" "[ '$QR_RST_AFTER' = '$QR_RST_BEFORE' ]"
QR_HTTP="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:3006/ || true)"
gate "qr local = 200" "[ '$QR_HTTP' = '200' ]"

# --- RÉSUMÉ / ROLLBACK ----------------------------------------------------------
log "=== RÉSUMÉ ==="
log "Backup DB        : $BACKUP + $SNAP"
log "Backup standalone : $BAK_TAR + dir $OLD"
log "Rollback proc    : pm2 stop hpp-app && rm -rf $APP_CWD && mv $OLD $APP_CWD && sed -i s/phase8G/phase8B/ $APP_ROOT/ecosystem.config.cjs && pm2 start $APP_ROOT/ecosystem.config.cjs && pm2 save && sqlite3 '$DB' \".restore '$SNAP'\" (si migration à annuler)"
log "=== PHASE 8G DEPLOY DONE — vérifier https://hpph.net/api/health (commit=phase8G) ==="
