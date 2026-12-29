#!/usr/bin/env bash
# ============================================================================
# PHASE 8F — DÉPLOIEMENT PRODUCTION hpph.net (pattern 8E éprouvé)
# cwd hpp-app = /opt/HPP-APP/.next/standalone (PORT 3008)
# Usage SUR le VPS : EXPECTED_SHA='<sha256 artefact>' CRON_SECRET='<secret prod>' \
#                    bash phase8F-deploy.sh
# Prérequis : tarball hpp-phase8F-*-standalone.tar.gz + phase8F-migration.sql
#             dans /opt/HPP-APP/deploy-vps/
# Sécurité : tout gate en échec = ABORT avant l'étape destructive suivante.
#            Migration ADDITIVE (2 tables + colonne lastActivityAt + FTS5 +
#            triggers). QR scellé vérifié AVANT et APRÈS. pm2 save persiste.
# ============================================================================
set -euo pipefail

APP_ROOT="/opt/HPP-APP"
DB="$APP_ROOT/db/custom.db"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
LOG="/tmp/hpp8f-deploy-$TS.log"
MIG="$APP_ROOT/deploy-vps/phase8F-migration.sql"
QR_DB="/opt/HPP-QR/data/hpp.db"
EXPECTED_SHA="${EXPECTED_SHA:-}"
CRON_SECRET="${CRON_SECRET:-}"

log(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$LOG"; }
gate(){ if eval "$2"; then log "GATE-OK  $1"; else log "GATE-FAIL $1 — ABORT"; exit 1; fi; }

log "=== PHASE 8F DEPLOY START ($TS) ==="

# --- PRE-FLIGHT -------------------------------------------------------------
gate "DB prod présente"          "[ -f '$DB' ]"
gate "Migration 8F présente"     "[ -f '$MIG' ]"
TARBALL="$(ls -1t $APP_ROOT/deploy-vps/hpp-phase8F-*-standalone.tar.gz 2>/dev/null | head -1 || true)"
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
BACKUP="$APP_ROOT/db/custom.db-pre-phase8F-$TS"
cp "$DB" "$BACKUP"
log "Backup T0 : $BACKUP ($(stat -c%s "$BACKUP") octets)"
INTEG="$(sqlite3 "$BACKUP" 'PRAGMA integrity_check;')"
gate "integrity_check backup = ok" "[ '$INTEG' = 'ok' ]"
SNAP="$APP_ROOT/db/custom.db-pre-phase8F-$TS.snapshot"
sqlite3 "$DB" ".backup '$SNAP'"
gate "snapshot .backup quick_check = ok" "[ \"\$(sqlite3 '$SNAP' 'PRAGMA quick_check;')\" = 'ok' ]"
sqlite3 "$SNAP" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8f-fk-pre-$TS.txt"
log "FK violations pré-migration : $(wc -l < "/tmp/hpp8f-fk-pre-$TS.txt" | tr -d ' ') (baseline documentée)"
for t in Quote Invoice "Order" ClientNote AuditLog Client; do
  C="$(sqlite3 "$SNAP" "SELECT COUNT(*) FROM $t;" 2>/dev/null || echo 'n/a')"
  log "Comptage $t (T0) : $C"
done

# --- ÉTAPE 2 : MIGRATION ADDITIVE 8F -----------------------------------------
# 2a. ALTER gardé : Client.lastActivityAt (nullable) — AVANT le fichier (le
#     backfill du fichier référence la colonne). Idempotent ×2.
HAS_COL="$(sqlite3 "$DB" "SELECT COUNT(*) FROM pragma_table_info('Client') WHERE name='lastActivityAt';")"
if [ "$HAS_COL" = "0" ]; then
  sqlite3 "$DB" 'ALTER TABLE "Client" ADD COLUMN "lastActivityAt" DATETIME;'
  log "Colonne Client.lastActivityAt ajoutée (guarded ALTER)"
else
  log "Colonne Client.lastActivityAt déjà présente — ALTER gardé sans effet"
fi

# 2b. Fichier migration (tables custom fields + FTS5 + triggers + backfill)
ALREADY="$(sqlite3 "$DB" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('CustomFieldDefinition','CustomFieldValue','clients_fts');")"
if [ "$ALREADY" = "3" ]; then
  log "Objets 8F déjà présents — migration idempotente re-exécutée sans effet"
fi
sqlite3 "$DB" < "$MIG"
log "Migration 8F appliquée (IF NOT EXISTS — idempotent)"
gate "integrity_check post-migration = ok" "[ \"\$(sqlite3 '$DB' 'PRAGMA integrity_check;')\" = 'ok' ]"
sqlite3 "$DB" 'PRAGMA foreign_key_check;' | sort > "/tmp/hpp8f-fk-post-$TS.txt"
FK_NEW="$(comm -13 "/tmp/hpp8f-fk-pre-$TS.txt" "/tmp/hpp8f-fk-post-$TS.txt" | wc -l | tr -d ' ')"
FK_TOTAL="$(wc -l < "/tmp/hpp8f-fk-post-$TS.txt" | tr -d ' ')"
log "FK violations : total=$FK_TOTAL nouvelles=$FK_NEW"
gate "foreign_key_check = 0 violation NOUVELLE" "[ '$FK_NEW' = '0' ]"
TB="$(sqlite3 "$DB" "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('CustomFieldDefinition','CustomFieldValue','clients_fts') ORDER BY name;" | tr '\n' ',')"
gate "tables 8F présentes" "[ '$TB' = 'CustomFieldDefinition,CustomFieldValue,clients_fts,' ]"
IDXC="$(sqlite3 "$DB" "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name LIKE 'CustomField%';")"
gate "index custom fields créés" "[ '$IDXC' -ge 3 ]"
TRG="$(sqlite3 "$DB" "SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND (name LIKE 'clients_fts_%' OR name LIKE 'client_8f_%');")"
gate "13 triggers 8F créés" "[ '$TRG' = '13' ]"
C1="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM CustomFieldDefinition;')"
C2="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM CustomFieldValue;')"
CC="$(sqlite3 "$DB" "SELECT COUNT(*) FROM Client;")"
FC="$(sqlite3 "$DB" 'SELECT COUNT(*) FROM clients_fts;')"
log "Comptages 8F : CustomFieldDefinition=$C1 CustomFieldValue=$C2 clients_fts=$FC / Client=$CC"
gate "tables custom fields vides (neuves)" "[ '$C1' = '0' ] && [ '$C2' = '0' ]"
gate "FTS peuplé = nb clients" "[ '$FC' = '$CC' ]"
NUL="$(sqlite3 "$DB" "SELECT COUNT(*) FROM Client WHERE \"lastActivityAt\" IS NULL;")"
gate "lastActivityAt backfill (0 NULL)" "[ '$NUL' = '0' ]"

# --- ÉTAPE 3 : SWAP STANDALONE (sibling, pattern 8A/8C/8E) --------------------
APP_CWD="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.pm_cwd)")"
APP_PORT="$(pm2 jlist | node -e "const a=JSON.parse(require('fs').readFileSync(0));console.log(a.find(x=>x.name==='hpp-app').pm2_env.env.PORT||'3000')")"
log "hpp-app cwd : $APP_CWD | port : $APP_PORT"
BAK_TAR="/tmp/hpp-standalone-pre8F-$TS.tar.gz"
tar -czf "$BAK_TAR" -C "$APP_CWD" \
  --exclude='db' --exclude='uploads' --exclude='invoices' --exclude='logs' \
  --exclude='deploy-vps' --exclude='node_modules/.cache' . || true
gate "backup tar standalone créé" "[ -f '$BAK_TAR' ] && [ \$(stat -c%s '$BAK_TAR') -gt 1000000 ]"
log "Backup standalone : $(du -h "$BAK_TAR" | awk '{print $1}')"

PARENT="$(dirname "$APP_CWD")"
STAGE="$PARENT/hpp8f-staging-$TS"
rm -rf "$STAGE" && mkdir -p "$STAGE"
tar -xzf "$TARBALL" -C "$STAGE"
gate "server.js dans staging"        "[ -f '$STAGE/server.js' ]"
gate "BUILD_ID staging"              "[ -f '$STAGE/.next-prod/BUILD_ID' ]"
gate "routes 8F — custom-fields"     "[ -f '$STAGE/.next-prod/server/app/api/gestion/custom-fields/route.js' ] && [ -f '$STAGE/.next-prod/server/app/api/gestion/custom-fields/[id]/route.js' ]"
gate "routes 8F — values + search"   "[ -f '$STAGE/.next-prod/server/app/api/gestion/custom-field-values/[entityType]/[entityId]/route.js' ] && [ -f '$STAGE/.next-prod/server/app/api/gestion/clients/search/route.js' ]"
gate "route session 8F"              "[ -f '$STAGE/.next-prod/server/app/api/gestion/session/route.js' ]"
gate "page custom-fields 8F"         "[ -f '$STAGE/.next-prod/server/app/gestion/more/custom-fields/page.js' ]"
gate "prisma client 8F"              "grep -q 'CustomFieldDefinition' '$STAGE/node_modules/.prisma/client/index.js'"
gate "statics présents"              "[ -d '$STAGE/.next-prod/static/chunks' ]"
gate "mdxeditor ABSENT"              "[ ! -d '$STAGE/node_modules/@mdxeditor' ]"
for p in db uploads invoices logs deploy-vps; do
  if [ -e "$APP_CWD/$p" ] && [ ! -e "$STAGE/$p" ]; then
    cp -a "$APP_CWD/$p" "$STAGE/$p"
    log "Chemin protégé reporté : $p"
  fi
done

pm2 stop hpp-app >/dev/null 2>&1 || true
OLD="$PARENT/hpp-standalone-pre8F-$TS"
mv "$APP_CWD" "$OLD" && mv "$STAGE" "$APP_CWD"
log "Swap effectué — ancien conservé : $OLD"

# --- ÉTAPE 4 : HPP_COMMIT=phase8F PERSISTÉ (ecosystem + pm2 save) -------------
sed -i "s/HPP_COMMIT: 'phase8E'/HPP_COMMIT: 'phase8F'/" "$APP_ROOT/ecosystem.config.cjs" || true
if ! grep -q "HPP_COMMIT: 'phase8F'" "$APP_ROOT/ecosystem.config.cjs"; then
  log "GATE-FAIL bump HPP_COMMIT ecosystem — ABORT"
  exit 1
fi
log "ecosystem.config.cjs : HPP_COMMIT=phase8F persisté"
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
gate "health commit=phase8F"   "echo '$H' | grep -q '\"commit\":\"phase8F\"'"
gate "health ok + db up"       "echo '$H' | grep -q '\"status\":\"ok\"' && echo '$H' | grep -q '\"db\":\"up\"'"
gate "health uploads writable" "echo '$H' | grep -q '\"uploads\":\"writable\"'"
gate "GET / = 200"             "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/)\" = '200' ]"
gate "GET /login = 200"        "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/login)\" = '200' ]"
gate "GET /sw.js = 200"        "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/sw.js)\" = '200' ]"
# 8F : RBAC anonyme
gate "anon /api/gestion/custom-fields = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/custom-fields)\" = '401' ]"
gate "anon /api/gestion/custom-field-values/CLIENT/x = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/custom-field-values/CLIENT/x)\" = '401' ]"
gate "anon /api/gestion/clients/search = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 'http://127.0.0.1:$APP_PORT/api/gestion/clients/search?q=Marie')\" = '401' ]"
gate "page /gestion/more/custom-fields protégée anon" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/gestion/more/custom-fields)\" != '200' ]"
# 8E régression : endpoints 8E toujours 401 anon
gate "anon /api/gestion/text-templates = 401" "[ \"\$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:$APP_PORT/api/gestion/text-templates)\" = '401' ]"
# Cron daily (INC-12 toujours résolu)
if [ -n "$CRON_SECRET" ]; then
  CR="$(curl -s --max-time 30 -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:$APP_PORT/api/cron/daily)"
  log "cron daily : $CR"
  gate "cron daily = 200 ok" "echo '$CR' | grep -q '\"ok\":true'"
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
log "Rollback proc    : pm2 stop hpp-app && rm -rf $APP_CWD && mv $OLD $APP_CWD"
log "                  && sed -i \"s/HPP_COMMIT: 'phase8F'/HPP_COMMIT: 'phase8E'/\" $APP_ROOT/ecosystem.config.cjs"
log "                  && pm2 start $APP_ROOT/ecosystem.config.cjs && pm2 save"
log "                  (objets 8F ADDITIFS : rollback code 8E compatible — restore DB seulement si corruption : cp $BACKUP $DB)"
log "=== PHASE 8F DEPLOY END — TOUS GATES VERTS ==="
