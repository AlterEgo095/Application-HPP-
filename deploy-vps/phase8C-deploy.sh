#!/usr/bin/env bash
# ============================================================================
# PHASE 8C — Déploiement prod hpph.net (pattern 8A, gates ABORT)
# Prérequis : VPS_ACCESS (jeton SSH via ssh_run.py), tarball 8C uploadé.
# Usage (côté sandbox, exécution par la direction) :
#   export VPS_PASS='...'  # fourni par la direction
#   python3 deploy-vps/ssh_run.py "bash /tmp/phase8C-deploy.sh"
# ============================================================================
set -euo pipefail

TS=$(date -u +%Y%m%dT%H%M%SZ)
APP=/opt/HPP-APP
QR_DB=/opt/HPP-QR/db/qr.db          # DB du service scellé (NE JAMAIS TOUCHER)
BACKUP=$APP/backups
TARBALL=/tmp/hpp-phase8C-standalone.tar.gz

abort() { echo "❌ ABORT: $1" >&2; exit 1; }
log()  { echo "[$(date -u +%H:%M:%S)] $1"; }

# ---- GATE 0 : QR scellé AVANT (sha256 DB QR + uptime pm2) ------------------
log "GATE 0 — QR scellé avant"
sha_before=$(sha256sum "$QR_DB" | cut -d' ' -f1)
log "sha256 QR avant = $sha_before"
pm2 jlist | grep -q '"hpp-qr"' || abort "pm2 hpp-qr introuvable"
qr_restarts=$(pm2 jlist | python3 -c "import json,sys; d=json.load(sys.stdin); print([p for p in d if p['name']=='hpp-qr'][0]['pm2_env']['restart_time'])")
log "hpp-qr restart_time = $qr_restarts (0 attendu)"

# ---- GATE 1 : espace disque ------------------------------------------------
free_gb=$(df --output=avail -BG / | tail -1 | tr -dc '0-9')
[ "$free_gb" -ge 5 ] || abort "disque < 5 Go libre ($free_gb Go)"

# ---- GATE 2 : backup DB T0 -------------------------------------------------
mkdir -p "$BACKUP"
cp "$APP/db/custom.db" "$BACKUP/db-pre-phase8C-$TS.db"
log "backup → $BACKUP/db-pre-phase8C-$TS.db"
sqlite3 "$BACKUP/db-pre-phase8C-$TS.db" "PRAGMA integrity_check;" | grep -q '^ok$' || abort "backup corrompu"

# ---- GATE 3 : migration additive ------------------------------------------
sqlite3 "$APP/db/custom.db" < /tmp/phase8C-migration.sql || abort "migration 8C échouée (backup T0 disponible)"
[ "$(sqlite3 "$APP/db/custom.db" 'SELECT count(*) FROM MassMessage')" = "0" ] || abort "MassMessage non vide après migration"
[ "$(sqlite3 "$APP/db/custom.db" 'SELECT count(*) FROM SavedRecipientList')" = "0" ] || abort "SavedRecipientList non vide"
sqlite3 "$APP/db/custom.db" "PRAGMA integrity_check;" | grep -q '^ok$' || abort "integrity_check KO après migration"
log "migration 8C appliquée (2 tables + 1 colonne + 6 index)"

# ---- GATE 4 : swap standalone sibling --------------------------------------
[ -f "$TARBALL" ] || abort "tarball 8C absent ($TARBALL)"
mkdir -p "$APP/next-staging-8C"
tar -xzf "$TARBALL" -C "$APP/next-staging-8C" || abort "extraction tarball"
[ -f "$APP/next-staging-8C/server.js" ] || abort "server.js absent du tarball"

log "swap + restart hpp-app"
pm2 stop hpp-app || true
rm -rf "$APP/next-prev-8A"
mv "$APP/next" "$APP/next-prev-8A"          # rollback prêt (tarball 8A conservé)
mv "$APP/next-staging-8C" "$APP/next"
pm2 restart hpp-app
sleep 8

# ---- GATE 5 : smoke prod ---------------------------------------------------
health=$(curl -sf http://localhost:3000/api/health) || abort "health KO après swap"
echo "$health" | grep -q '"commit":"phase8C"' || abort "commit != phase8C : $health"
curl -sf -o /dev/null http://localhost:3000/login || abort "login KO"
curl -sf -o /dev/null http://localhost:3000/gestion/messages-bulk || abort "messages-bulk KO"
log "smoke OK : $health"

# ---- GATE 6 : QR scellé APRÈS ---------------------------------------------
sha_after=$(sha256sum "$QR_DB" | cut -d' ' -f1)
[ "$sha_before" = "$sha_after" ] || abort "QR DB MODIFIÉE (sha avant=$sha_before après=$sha_after)"
qr_restarts_after=$(pm2 jlist | python3 -c "import json,sys; d=json.load(sys.stdin); print([p for p in d if p['name']=='hpp-qr'][0]['pm2_env']['restart_time'])")
[ "$qr_restarts_after" = "$qr_restarts" ] || abort "hpp-qr a redémarré ($qr_restarts → $qr_restarts_after)"
log "QR scellé intact : sha256 $sha_after · restarts $qr_restarts_after"

# ---- Rollback (si besoin, manuel) -----------------------------------------
# pm2 stop hpp-app && rm -rf $APP/next && mv $APP/next-prev-8A $APP/next && pm2 restart hpp-app
# cp $BACKUP/db-pre-phase8C-$TS.db $APP/db/custom.db  (avec app stoppée)
log "✅ DÉPLOIEMENT 8C TERMINÉ — commit phase8C, rollback prêt ($APP/next-prev-8A + $BACKUP/db-pre-phase8C-$TS.db)"
