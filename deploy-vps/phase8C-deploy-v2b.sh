#!/usr/bin/env bash
# ============================================================================
# PHASE 8C — DÉPLOIEMENT PRODUCTION hpph.net (pattern 8A éprouvé, layout réel)
# cwd hpp-app = /opt/HPP-APP/.next/standalone (PORT 3008)
# Usage SUR le VPS : EXPECTED_SHA='<sha256 artefact>' bash phase8C-deploy-v2.sh
# Prérequis : tarball hpp-phase8C-*-standalone.tar.gz + phase8C-migration.sql
#             dans /opt/HPP-APP/deploy-vps/
# Sécurité : tout gate en échec = ABORT (exit 1) avant l'étape destructive
#            suivante. QR scellé vérifié AVANT et APRÈS. pm2 save persiste
#            HPP_COMMIT (corrige la résurrection phase7.5 via dump.pm2).
# ============================================================================
set -euo pipefail

APP_ROOT="/opt/HPP-APP"
DB="$APP_ROOT/db/custom.db"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
LOG="/tmp/hpp8c-deploy-$TS.log"
MIG="$APP_ROOT/deploy-vps/phase8C-migration.sql"
QR_DB="/opt/HPP-QR/data/hpp.db"
EXPECTED_SHA="${EXPECTED_SHA:-}"

log(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$LOG"; }
gate(){ if eval "$2"; then log "GATE-OK  $1"; else log "GATE-FAIL $1 — ABORT"; exit 1; fi; }

log "=== PHASE 8C REDEPLOY (INC-12 jsdom27) START ($TS) ==="

# --- PRE-FLIGHT -------------------------------------------------------------
gate "DB prod présente"          "[ -f '$DB' ]"
gate "Migration 8C présente"     "[ -f '$MIG' ]"
TARBALL="$(ls -1t $APP_ROOT/deploy-vps/hpp-phase8C-*-standalone.tar.gz 2>/dev/null | head -1 || true)"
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
log "hpp-qr avant : restarts=$QR_RST_BEFORE (inchangé requis — le reset 0 du $([ -n "${QR_RST_BEFORE}" ] && echo "") daemon externe est documenté au rapport)"

# --- ÉTAPE 1 : BACKUP DB T0 (cp + snapshot .backup — double ceinture) -------
BACKUP="$APP_ROOT/db/custom.db-pre-phase8C-$TS"
cp "$DB" "$BACKUP"
log "Backup T0 : $BACKUP ($(stat -c%s "$BACKUP") octets)"
INTEG="$(sqlite3 "$BACKUP" 'PRAGMA integrity_check;')"
gate "integrity_check backup = ok" "[ '$INTEG' = 'ok' ]"
SNAP="$APP_ROOT/db/custom.db-pre-phase8C-$TS.snapshot"
sqlite3 "$DB" ".backup '$SNAP'"
gate "snapshot .backup quick_check = ok" "[ \"\$(sqlite3 '$SNAP' 'PRAGMA quick_check;')\" = 'ok' ]"
sqlite3 "$SNAP" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8c-fk-pre-$TS.txt"
log "FK violations pré-migration : $(wc -l < "/tmp/hpp8c-fk-pre-$TS.txt" | tr -d ' ') (baseline documentée : 33)"
for t in User Client Invoice Notification AuditLog; do
  C="$(sqlite3 "$SNAP" "SELECT COUNT(*) FROM $t;" 2>/dev/null || echo 'n/a')"
  log "Comptage $t (T0) : $C"
done

# --- ÉTAPE 2 : MIGRATION DÉJÀ APPLIQUÉE (INC-12 hotfix redeploy) — vérif -------
log "Migration 8C déjà appliquée lors du deploy 07:49 — vérification présence"
TB="$(sqlite3 "$DB" "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('MassMessage','SavedRecipientList') ORDER BY name;" | tr '\n' ',')"
gate "tables 8C présentes" "[ '$TB' = 'MassMessage,SavedRecipientList,' ]"
gate "integrity_check post-migration = ok" "[ \"\$(sqlite3 '$DB' 'PRAGMA integrity_check;')\" = 'ok' ]"
sqlite3 "$DB" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8c-fk-post-$TS.txt"
FK_NEW="$(comm -13 "/tmp/hpp8c-fk-pre-$TS.txt" "/tmp/hpp8c-fk-post-$TS.txt" | wc -l | tr -d ' ')"
FK_TOTAL="$(wc -l < "/tmp/hpp8c-fk-post-$TS.txt" | tr -d ' ')"
log "FK violations : total=$FK_TOTAL nouvelles=$FK_NEW"
gate "foreign_key_check = 0 violation NOUVELLE" "[ '$FK_NEW' = '0' ]"
T2="$(sqlite3 "$DB" "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('MassMessage','SavedRecipientList') ORDER BY name;" | tr '\n' ',')"
C1="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM MassMessage;')"
C2="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM SavedRecipientList;')"
log "Comptages 8C : MassMessage=$C1 SavedRecipientList=$C2"
NTOT="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM Notification;')"
NSYS="$(sqlite3 "$DB" "SELECT COUNT(*) FROM Notification WHERE category='SYSTEM';")"
log "Notification : total=$NTOT category SYSTEM=$NSYS (identité attendue)"
gate "category=SYSTEM sur 100% des notifications existantes" "[ '$NSYS' = '$NTOT' ]"
IDXC="$(sqlite3 "$DB" "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name IN ('MassMessage_reference_key','MassMessage_category_createdAt_idx','MassMessage_sentBy_sentAt_idx','Notification_category_createdAt_idx','Notification_userId_category_readAt_idx','SavedRecipientList_createdBy_idx');")"
gate "6 index additifs créés" "[ '$IDXC' = '6' ]"

# --- ÉTAPE 3 : SWAP STANDALONE (sibling, pattern 8A) --------------------------
APP_CWD="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.pm_cwd)")"
APP_PORT="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.env.PORT||'3000')")"
log "hpp-app cwd : $APP_CWD | port : $APP_PORT"
BAK_TAR="/tmp/hpp-standalone-pre8C-$TS.tar.gz"
tar -czf "$BAK_TAR" -C "$APP_CWD" \
  --exclude='db' --exclude='uploads' --exclude='invoices' --exclude='logs' \
  --exclude='deploy-vps' --exclude='node_modules/.cache' . || true
gate "backup tar standalone créé" "[ -f '$BAK_TAR' ] && [ \$(stat -c%s '$BAK_TAR') -gt 1000000 ]"
log "Backup standalone : $(du -h "$BAK_TAR" | awk '{print $1}')"

PARENT="$(dirname "$APP_CWD")"
STAGE="$PARENT/hpp8c-staging-$TS"
rm -rf "$STAGE" && mkdir -p "$STAGE"
tar -xzf "$TARBALL" -C "$STAGE"
gate "server.js dans staging"  "[ -f '$STAGE/server.js' ]"
gate "BUILD_ID staging"        "[ -f '$STAGE/.next-prod/BUILD_ID' ]"
gate "routes 8C API artefact"  "[ -f '$STAGE/.next-prod/server/app/api/gestion/messages-bulk/send/route.js' ] && [ -f '$STAGE/.next-prod/server/app/api/gestion/recipient-lists/route.js' ]"
gate "page wizard 8C artefact" "[ -f '$STAGE/.next-prod/server/app/gestion/messages-bulk/new/page.js' ]"
gate "prisma client 8C"        "grep -q 'MassMessage' '$STAGE/node_modules/.prisma/client/index.js'"
gate "statics présents"        "[ -d '$STAGE/.next-prod/static/chunks' ]"
for p in db uploads invoices logs deploy-vps; do
  if [ -e "$APP_CWD/$p" ] && [ ! -e "$STAGE/$p" ]; then
    cp -a "$APP_CWD/$p" "$STAGE/$p"
    log "Chemin protégé reporté : $p"
  fi
done

pm2 stop hpp-app >/dev/null 2>&1 || true
OLD="$PARENT/hpp-standalone-pre8C-$TS"
mv "$APP_CWD" "$OLD" && mv "$STAGE" "$APP_CWD"
log "Swap effectué — ancien conservé : $OLD"

# --- ÉTAPE 4 : HPP_COMMIT=phase8C PERSISTÉ (ecosystem + pm2 save) -------------
sed -i "s/HPP_COMMIT: 'phase7.5'/HPP_COMMIT: 'phase8C'/" "$APP_ROOT/ecosystem.config.cjs" || true
if ! grep -q "HPP_COMMIT: 'phase8C'" "$APP_ROOT/ecosystem.config.cjs"; then
  log "GATE-FAIL bump HPP_COMMIT ecosystem — ABORT"
  exit 1
fi
log "ecosystem.config.cjs : HPP_COMMIT=phase8C persisté"
pm2 delete hpp-app >/dev/null 2>&1 || true
pm2 start "$APP_ROOT/ecosystem.config.cjs" >/dev/null 2>&1
sleep 8
pm2 save >/dev/null 2>&1
log "pm2 save effectué (env persiste aux futurs restarts daemon)"
APP_STATUS="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.status)")"
gate "hpp-app online" "[ '$APP_STATUS' = 'online' ]"

# --- ÉTAPE 5 : SMOKE TESTS -----------------------------------------------------
H="$(curl -s --max-time 15 http://127.0.0.1:$APP_PORT/api/health)"
log "health local : $H"
gate "health commit=phase8C"   "echo '$H' | grep -q '\"commit\":\"phase8C\"'"
gate "health ok + db up"       "echo '$H' | grep -q '\"status\":\"ok\"' && echo '$H' | grep -q '\"db\":\"up\"'"
gate "health uploads writable" "echo '$H' | grep -q '\"uploads\":\"writable\"'"
gate "GET / = 200"             "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/)\" = '200' ]"
gate "GET /login = 200"        "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/login)\" = '200' ]"
gate "sw.js = 200"             "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/sw.js)\" = '200' ]"
gate "page messages-bulk protégée anon" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/gestion/messages-bulk)\" != '200' ]"
gate "anon /api/gestion/messages-bulk = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/messages-bulk)\" = '401' ]"
gate "anon /api/gestion/recipient-lists = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/recipient-lists)\" = '401' ]"
gate "anon POST preview = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:$APP_PORT/api/gestion/messages-bulk/preview)\" = '401' ]"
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
log "Rollback proc    : pm2 stop hpp-app && rm -rf $APP_CWD && mv $OLD $APP_CWD"
log "                  && sed -i \"s/HPP_COMMIT: 'phase8C'/HPP_COMMIT: 'phase7.5'/\" $APP_ROOT/ecosystem.config.cjs"
log "                  && pm2 start $APP_ROOT/ecosystem.config.cjs && pm2 save"
log "                  (si DB corrompue, app stoppée : cp $BACKUP $DB)"
log "=== PHASE 8C REDEPLOY END — TOUS GATES VERTS ==="
