#!/usr/bin/env bash
# ============================================================================
# PHASE 8G — BUILD DE L'ARTEFACT STANDALONE (pattern 8E/8F éprouvé)
#
# Produit : dist/hpp-phase8G-<ts>-standalone.tar.gz (sftp_put vers
#           /opt/HPP-APP/deploy-vps/ puis phase8G-deploy.sh)
#
# Build HPP_DIST_DIR=.next-prod → n'écrase PAS le .next du dev server (INC-2/INC-10).
# Baseline attendue : 562 Vitest (+63 8G) · 58 Playwright (+9 8G) · TSC 0.
# ============================================================================
set -euo pipefail

TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="dist"
DIST=".next-prod"
mkdir -p "$OUT"

echo "=== 1/5 Vérifications pré-build ==="
node -e "const p=require('./package.json'); if(p.dependencies.next !== '16.5.3') { console.error('FAIL: next != 16.5.3'); process.exit(1); } if(!p.dependencies.nodemailer) { console.error('FAIL: nodemailer absent (8G-1)'); process.exit(1); } console.log('OK: next 16.5.3 + nodemailer présent')"
npx tsc --noEmit
echo "OK: TSC 0"

echo "=== 2/5 Tests avant build (baseline 562 + 8G) ==="
npx vitest run --reporter=dot 2>&1 | tail -3
echo "OK: Vitest"

echo "=== 3/5 Build production (HPP_DIST_DIR=$DIST — dev server intouché) ==="
rm -rf "$DIST"
NODE_ENV=production HPP_DIST_DIR="$DIST" npx next build

echo "=== 4/5 Layout réel (statics → standalone, INC-2/INC-10) ==="
gate(){ if eval "$2"; then echo "GATE-OK  $1"; else echo "GATE-FAIL $1 — ABORT"; exit 1; fi; }
gate "standalone produit" "[ -f '$DIST/standalone/server.js' ]"
gate "BUILD_ID"           "[ -f '$DIST/BUILD_ID' ]"
mkdir -p "$DIST/standalone/$DIST"
cp -r "$DIST/static" "$DIST/standalone/$DIST/static"
cp -r public "$DIST/standalone/"
gate "statics embarqués" "[ -d '$DIST/standalone/$DIST/static/chunks' ]"

ROOT="$OUT/hpp8g-root-$TS"
rm -rf "$ROOT" && mkdir -p "$ROOT"
mv "$DIST/standalone"/* "$ROOT"/
mv "$DIST/standalone"/.[!.]* "$ROOT"/ 2>/dev/null || true
# PURGE ROOT (pattern 8E/8F : layout runtime SEUL — pas de .env ni de DB)
find "$ROOT" -mindepth 1 -maxdepth 1 \
  ! -name 'server.js' ! -name 'package.json' ! -name 'node_modules' \
  ! -name '.next-prod' ! -name 'public' -exec rm -rf {} +
rm -rf "$ROOT/db" "$ROOT/uploads" "$ROOT/invoices" || true
gate "SECRET-SCAN : .env ABSENT du root" "[ ! -e '$ROOT/.env' ]"
gate "SECRET-SCAN : pas de .db dans le root" "[ -z \"\$(find '$ROOT' -maxdepth 2 -name '*.db' -o -name '*.db-*' 2>/dev/null)\" ]"
gate "layout runtime minimal" "[ \"\$(ls -A '$ROOT' | wc -l)\" -le 8 ]"

echo "=== 5/5 Gates artefact 8G ==="
gate "server.js"                    "[ -f '$ROOT/server.js' ]"
gate "BUILD_ID"                     "[ -f '$ROOT/$DIST/BUILD_ID' ]"
gate "route emails send"            "[ -f '$ROOT/$DIST/server/app/api/gestion/emails/send/route.js' ]"
gate "route emails log"             "[ -f '$ROOT/$DIST/server/app/api/gestion/emails/log/route.js' ]"
gate "route emails retry"           "[ -f '$ROOT/$DIST/server/app/api/gestion/emails/[id]/retry/route.js' ]"
gate "route search global"          "[ -f '$ROOT/$DIST/server/app/api/gestion/search/route.js' ]"
gate "route notes comments"         "[ -f '$ROOT/$DIST/server/app/api/gestion/notes/[id]/comments/route.js' ]"
gate "route note comment [id]"      "[ -f '$ROOT/$DIST/server/app/api/gestion/notes/comments/[commentId]/route.js' ]"
gate "route note reactions"         "[ -f '$ROOT/$DIST/server/app/api/gestion/notes/comments/[commentId]/reactions/route.js' ]"
gate "route note reaction emoji"    "[ -f '$ROOT/$DIST/server/app/api/gestion/notes/comments/[commentId]/reactions/[emoji]/route.js' ]"
gate "page emails"                  "[ -f '$ROOT/$DIST/server/app/gestion/emails/page.js' ]"
gate "prisma 8G"                    "grep -q 'EmailLog' '$ROOT/node_modules/.prisma/client/index.js' && grep -q 'NoteComment' '$ROOT/node_modules/.prisma/client/index.js'"
gate "nodemailer embarqué (serveur)" "[ -d '$ROOT/node_modules/nodemailer' ]"
gate "TipTap chunk client (lazy)"   "find '$ROOT/$DIST/static/chunks' -name '*.js' | xargs grep -l 'tiptap' 2>/dev/null | head -1 | grep -q ."
gate "CommandPalette chunk client (lazy)" "find '$ROOT/$DIST/static/chunks' -name '*.js' | xargs grep -l 'hpp-palette-input' 2>/dev/null | head -1 | grep -q ."

# Bundle budget (≤ 250 KB gzip) — chunks INITIAUX (TipTap/CommandPalette/EmailComposer lazy)
echo "=== Bundle budget (chunks initiaux, gzip) ==="
mkdir -p /tmp/hpp8g-bundle
find "$ROOT/$DIST/static/chunks" -name "*.js" -size -400k -exec cp {} /tmp/hpp8g-bundle/ \; 2>/dev/null || true
GZIP_TOTAL=$(for f in /tmp/hpp8g-bundle/*.js; do gzip -c "$f" | wc -c; done | awk '{s+=$1} END {print s}')
echo "Somme gzip chunks statiques (approx. initiaux) : $((GZIP_TOTAL/1024)) KB — TipTap/CommandPalette/EmailComposer (lazy) exclus de l'initial load"
rm -rf /tmp/hpp8g-bundle

TAR="$OUT/hpp-phase8G-$TS-standalone.tar.gz"
tar -czf "$TAR" -C "$ROOT" .
SHA="$(sha256sum "$TAR" | awk '{print $1}')"
echo "=== ARTEFACT PRÊT ==="
echo "Fichier : $TAR ($(du -h "$TAR" | awk '{print $1}'))"
echo "sha256  : $SHA"
echo "Upload  : python3 deploy-vps/sftp_put.py \"$TAR\" /opt/HPP-APP/deploy-vps/"
echo "        : python3 deploy-vps/sftp_put.py deploy-vps/phase8G-migration.sql /opt/HPP-APP/deploy-vps/"
echo "Deploy  : EXPECTED_SHA='$SHA' CRON_SECRET='<secret prod>' bash /opt/HPP-APP/deploy-vps/phase8G-deploy.sh"
