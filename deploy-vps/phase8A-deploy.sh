#!/usr/bin/env bash
# ============================================================================
# PHASE 8A — DÉPLOIEMENT PRODUCTION hpph.net (convention P0 éprouvée)
# À exécuter SUR le VPS : EXPECTED_SHA='<sha256 artefact>' bash phase8A-deploy.sh
# Pré-requis : artefact tarball + phase8A-migration.sql dans /opt/HPP-APP/deploy-vps/
# Sécurité : tout gate en échec = ABORT (exit 1) avant l'étape destructive suivante.
# ============================================================================
set -euo pipefail

APP_ROOT="/opt/HPP-APP"
DB="$APP_ROOT/db/custom.db"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
LOG="/tmp/hpp8a-deploy-$TS.log"
MIG="$APP_ROOT/deploy-vps/phase8A-migration.sql"
EXPECTED_SHA="${EXPECTED_SHA:-}"

log(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$LOG"; }
gate(){ if eval "$2"; then log "GATE-OK  $1"; else log "GATE-FAIL $1 — ABORT"; exit 1; fi; }

log "=== PHASE 8A DEPLOY START ($TS) ==="

# --- PRE-FLIGHT -------------------------------------------------------------
gate "DB prod présente"            "[ -f '$DB' ]"
gate "Migration 8A présente"       "[ -f '$MIG' ]"
TARBALL="$(ls -1t $APP_ROOT/deploy-vps/hpp-phase8A-*-standalone.tar.gz 2>/dev/null | head -1 || true)"
gate "Artefact tarball présent"    "[ -n '$TARBALL' ] && [ -f '$TARBALL' ]"
ART_SHA="$(sha256sum "$TARBALL" | awk '{print $1}')"
log "Artefact : $TARBALL"
log "sha256 artefact : $ART_SHA"
if [ -n "$EXPECTED_SHA" ]; then
  gate "sha256 artefact = attendu" "[ '$ART_SHA' = '$EXPECTED_SHA' ]"
fi
command -v sqlite3 >/dev/null && log "sqlite3 OK"
command -v pm2 >/dev/null && log "pm2 OK"

# --- ÉTAPE 1 : BACKUP DB T0 -------------------------------------------------
BACKUP="$APP_ROOT/db/custom.db-pre-phase8A-$TS"
cp "$DB" "$BACKUP"
log "Backup T0 : $BACKUP ($(stat -c%s "$BACKUP") octets)"
INTEG="$(sqlite3 "$BACKUP" 'PRAGMA integrity_check;')"
gate "integrity_check backup = ok" "[ '$INTEG' = 'ok' ]"

# Snapshot cohérent en ligne (lecteurs WAL protégés) — 2e ceinture
SNAP="$APP_ROOT/db/custom.db-pre-phase8A-$TS.snapshot"
sqlite3 "$DB" ".backup '$SNAP'"
gate "snapshot .backup quick_check = ok" "[ \"\$(sqlite3 '$SNAP' 'PRAGMA quick_check;')\" = 'ok' ]"
# Référence FK pré-migration (les violations préexistantes sont documentées, cf. DECISIONS_LOG)
sqlite3 "$SNAP" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8a-fk-pre-$TS.txt"
log "FK violations pré-migration : $(wc -l < "/tmp/hpp8a-fk-pre-$TS.txt" | tr -d ' ')"

# --- ÉTAPE 2 : SCEAU QR AVANT ----------------------------------------------
QR_SEAL_BEFORE="$(sha256sum /opt/HPP-QR/data/hpp.db | awk '{print $1}')"
log "QR seal AVANT : $QR_SEAL_BEFORE"
QR_RST_BEFORE="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-qr').pm2_env.restart_time)")"
gate "hpp-qr 0 restarts avant déploiement" "[ '$QR_RST_BEFORE' = '0' ]"
log "hpp-qr avant : restarts=$QR_RST_BEFORE"

# --- ÉTAPE 3 : MIGRATION SQL ADDITIVE ---------------------------------------
log "Application migration : $MIG"
sqlite3 -bail "$DB" < "$MIG"
gate "integrity_check post-migration = ok" "[ \"\$(sqlite3 '$DB' 'PRAGMA integrity_check;')\" = 'ok' ]"
# Gate FK : AUCUNE violation NOUVELLE (les préexistantes sont orphelins legacy documentés)
sqlite3 "$DB" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8a-fk-post-$TS.txt"
FK_NEW="$(comm -13 "/tmp/hpp8a-fk-pre-$TS.txt" "/tmp/hpp8a-fk-post-$TS.txt" | wc -l | tr -d ' ')"
FK_TOTAL="$(wc -l < "/tmp/hpp8a-fk-post-$TS.txt" | tr -d ' ')"
log "FK violations : total=$FK_TOTAL nouvelles=$FK_NEW"
gate "foreign_key_check = 0 violation NOUVELLE" "[ '$FK_NEW' = '0' ]"
T3="$(sqlite3 "$DB" "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('DocumentTemplate','DocumentSignature','DocumentHeader') ORDER BY name;" | tr '\n' ',')"
gate "3 tables 8A créées" "[ '$T3' = 'DocumentHeader,DocumentSignature,DocumentTemplate,' ]"
C1="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM DocumentTemplate;')"
C2="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM DocumentSignature;')"
C3="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM DocumentHeader;')"
log "Comptes tables 8A : Template=$C1 Signature=$C2 Header=$C3 (0 attendu)"
gate "tables 8A vides" "[ '$C1$C2$C3' = '000' ]"
USERS="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM User;')"
INVOICES="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM Invoice;')"
AUDITS="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM AuditLog;')"
log "Données préservées : User=$USERS Invoice=$INVOICES AuditLog=$AUDITS"

# --- ÉTAPE 4 : SWAP STANDALONE + RESTART ------------------------------------
APP_CWD="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.pm_cwd)")"
APP_PORT="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.env.PORT||'3000')")"
TOTP_DEF="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.env.HPP_TOTP_DEFERRED||'(absent)')")"
log "hpp-app cwd : $APP_CWD | port : $APP_PORT | HPP_TOTP_DEFERRED : $TOTP_DEF"

# Backup tar du standalone courant (rollback, hors db/uploads/invoices/logs)
BAK_TAR="/tmp/hpp-standalone-pre8A-$TS.tar.gz"
tar -czf "$BAK_TAR" -C "$APP_CWD" \
  --exclude='db' --exclude='uploads' --exclude='invoices' --exclude='logs' \
  --exclude='deploy-vps' --exclude='node_modules/.cache' . || true
gate "backup tar standalone créé" "[ -f '$BAK_TAR' ] && [ \$(stat -c%s '$BAK_TAR') -gt 1000000 ]"
log "Backup standalone : $(du -h "$BAK_TAR" | awk '{print $1}')"

# Extraction vers staging neuf, HORS du répertoire vivant (sibling)
PARENT="$(dirname "$APP_CWD")"
STAGE="$PARENT/hpp8a-staging-$TS"
rm -rf "$STAGE" && mkdir -p "$STAGE"
tar -xzf "$TARBALL" -C "$STAGE"
gate "server.js dans staging" "[ -f '$STAGE/server.js' ]"
NEW_BUILD_ID="$(cat "$STAGE/.next-prod/BUILD_ID")"
log "BUILD_ID nouveau : $NEW_BUILD_ID"
gate "routes 8A dans artefact" "[ -f '$STAGE/.next-prod/server/app/api/gestion/templates/route.js' ]"
gate "page 8A dans artefact"   "[ -f '$STAGE/.next-prod/server/app/gestion/more/templates/page.js' ]"
gate "prisma client 8A"        "grep -q 'DocumentTemplate' '$STAGE/node_modules/.prisma/client/index.js'"

# Report des chemins protégés (layout A : server.js à la racine de cwd)
for p in db uploads invoices logs deploy-vps; do
  if [ -e "$APP_CWD/$p" ] && [ ! -e "$STAGE/$p" ]; then
    cp -a "$APP_CWD/$p" "$STAGE/$p"
    log "Chemin protégé reporté : $p"
  fi
done

# Swap : ancien déplacé (sibling, même fs → rename instantané), staging promu
pm2 stop hpp-app >/dev/null 2>&1 || true
OLD="$PARENT/hpp-standalone-pre8A-$TS"
mv "$APP_CWD" "$OLD" && mv "$STAGE" "$APP_CWD"
log "Swap effectué — ancien conservé : $OLD"

export HPP_COMMIT=phase8A
pm2 restart hpp-app --update-env >/dev/null 2>&1
sleep 8
APP_STATUS="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.status)")"
gate "hpp-app online" "[ '$APP_STATUS' = 'online' ]"

# --- ÉTAPE 5 : SMOKE TESTS --------------------------------------------------
H="$(curl -s --max-time 15 http://127.0.0.1:$APP_PORT/api/health)"
log "health local : $H"
gate "health commit=phase8A"   "echo '$H' | grep -q '\"commit\":\"phase8A\"'"
gate "health ok + db up"       "echo '$H' | grep -q '\"status\":\"ok\"' && echo '$H' | grep -q '\"db\":\"up\"'"
gate "health uploads writable" "echo '$H' | grep -q '\"uploads\":\"writable\"'"
gate "GET / = 200"             "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/)\" = '200' ]"
gate "GET /login = 200"        "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/login)\" = '200' ]"
BC="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST http://127.0.0.1:$APP_PORT/api/auth/gestion/login -H 'Content-Type: application/json' -d '{"email":"nobody@x.zz","password":"wrongpass"}' || true)"
log "badcreds : HTTP $BC (401 attendu)"
gate "badcreds = 401" "[ '$BC' = '401' ]"
for ep in templates signatures headers logos invoices settings; do
  C="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/$ep || true)"
  gate "anon /api/gestion/$ep = 401" "[ '$C' = '401' ]"
done
ANON_PAGE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/gestion/more/templates || true)"
gate "anon /gestion/more/templates protégé" "[ '$ANON_PAGE' != '200' ]"
gate "sw.js = 200" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/sw.js)\" = '200' ]"
pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));const e=a.find(x=>x.name==='hpp-app').pm2_env.env;console.log('pm2 env: HPP_COMMIT='+e.HPP_COMMIT+' | HPP_TOTP_DEFERRED='+e.HPP_TOTP_DEFERRED)"

# --- ÉTAPE 6 : SCEAU QR APRÈS ----------------------------------------------
QR_SEAL_AFTER="$(sha256sum /opt/HPP-QR/data/hpp.db | awk '{print $1}')"
log "QR seal APRÈS : $QR_SEAL_AFTER"
gate "QR seal inchangé" "[ '$QR_SEAL_BEFORE' = '$QR_SEAL_AFTER' ]"
QR_RST_AFTER="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-qr').pm2_env.restart_time)")"
gate "hpp-qr restarts = 0" "[ '$QR_RST_AFTER' = '0' ]"
QR_HTTP="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:3006/ || true)"
gate "qr local = 200" "[ '$QR_HTTP' = '200' ]"

# --- RÉSUMÉ / ROLLBACK ------------------------------------------------------
log "=== RÉSUMÉ ==="
log "Backup DB        : $BACKUP + $SNAP"
log "Backup standalone : $BAK_TAR + dir $OLD"
log "Rollback proc    : pm2 stop hpp-app && rm -rf $APP_CWD && mv $OLD $APP_CWD && pm2 restart hpp-app && (si besoin) cp $BACKUP $DB"
log "=== PHASE 8A DEPLOY END — TOUS GATES VERTS ==="
