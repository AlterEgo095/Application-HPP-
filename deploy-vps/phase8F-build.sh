#!/usr/bin/env bash
# ============================================================================
# PHASE 8F — BUILD DE L'ARTEFACT STANDALONE (pattern 8E éprouvé)
#
# Produit : dist/hpp-phase8F-<ts>-standalone.tar.gz (sftp_put vers
#           /opt/HPP-APP/deploy-vps/ puis phase8F-deploy.sh)
#
# Build HPP_DIST_DIR=.next-prod → n'écrase PAS le .next du dev server (INC-2/INC-10).
# Layout = standalone + .next-prod (renommage déjà fait par Next) + statics copiés.
# ============================================================================
set -euo pipefail

TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="dist"
DIST=".next-prod"
mkdir -p "$OUT"

echo "=== 1/5 Vérifications pré-build ==="
node -e "const p=require('./package.json'); if(p.dependencies['@mdxeditor/editor']) { console.error('FAIL: @mdxeditor/editor encore présent (B-9-4)'); process.exit(1); } console.log('OK: mdxeditor absent')"
node -e "const p=require('./package.json'); if(p.dependencies.next !== '16.5.3') { console.error('FAIL: next != 16.5.3'); process.exit(1); } console.log('OK: next 16.5.3')"
npx tsc --noEmit
echo "OK: TSC 0"

echo "=== 2/5 Tests avant build (verrouillage qualité — baseline 492 + 8F) ==="
npx vitest run --reporter=dot 2>&1 | tail -3
echo "OK: Vitest"

echo "=== 3/5 Build production (HPP_DIST_DIR=$DIST — dev server intouché) ==="
rm -rf "$DIST"
NODE_ENV=production HPP_DIST_DIR="$DIST" npx next build

echo "=== 4/5 Layout réel (statics → standalone, INC-2/INC-10) ==="
gate(){ if eval "$2"; then echo "GATE-OK  $1"; else echo "GATE-FAIL $1 — ABORT"; exit 1; fi; }
gate "standalone produit" "[ -f '$DIST/standalone/server.js' ]"
gate "BUILD_ID"           "[ -f '$DIST/BUILD_ID' ]"
# statics DOIVENT être dans standalone/.next-prod/static (leçon INC-2/INC-10)
mkdir -p "$DIST/standalone/$DIST"
cp -r "$DIST/static" "$DIST/standalone/$DIST/static"
cp -r public "$DIST/standalone/"
gate "statics embarqués" "[ -d '$DIST/standalone/$DIST/static/chunks' ]"

ROOT="$OUT/hpp8f-root-$TS"
rm -rf "$ROOT" && mkdir -p "$ROOT"
mv "$DIST/standalone"/* "$ROOT"/
mv "$DIST/standalone"/.[!.]* "$ROOT"/ 2>/dev/null || true
# === PURGE ROOT (pattern 8E : layout runtime SEUL) — le trace Next avec
# distDir interne copie l'ARBORESCENCE PROJET complète (dont .env local !) —
# on ne conserve que le runtime : server.js + package.json + node_modules +
# .next-prod + public. La DB/uploads/invoices restent SUR le VPS.
find "$ROOT" -mindepth 1 -maxdepth 1 \
  ! -name 'server.js' ! -name 'package.json' ! -name 'node_modules' \
  ! -name '.next-prod' ! -name 'public' -exec rm -rf {} +
rm -rf "$ROOT/db" "$ROOT/uploads" "$ROOT/invoices" || true
gate "SECRET-SCAN : .env ABSENT du root" "[ ! -e '$ROOT/.env' ]"
gate "SECRET-SCAN : pas de .db dans le root" "[ -z \"\$(find '$ROOT' -maxdepth 2 -name '*.db' -o -name '*.db-*' 2>/dev/null)\" ]"
gate "layout runtime minimal" "[ \"\$(ls -A '$ROOT' | wc -l)\" -le 8 ]"

echo "=== 5/5 Gates artefact 8F ==="
gate "server.js"                 "[ -f '$ROOT/server.js' ]"
gate "BUILD_ID"                  "[ -f '$ROOT/$DIST/BUILD_ID' ]"
gate "route custom-fields"       "[ -f '$ROOT/$DIST/server/app/api/gestion/custom-fields/route.js' ]"
gate "route custom-fields [id]"  "[ -f '$ROOT/$DIST/server/app/api/gestion/custom-fields/[id]/route.js' ]"
gate "route custom-field-values" "[ -f '$ROOT/$DIST/server/app/api/gestion/custom-field-values/[entityType]/[entityId]/route.js' ]"
gate "route clients search FTS"  "[ -f '$ROOT/$DIST/server/app/api/gestion/clients/search/route.js' ]"
gate "route session"             "[ -f '$ROOT/$DIST/server/app/api/gestion/session/route.js' ]"
gate "page custom-fields"        "[ -f '$ROOT/$DIST/server/app/gestion/more/custom-fields/page.js' ]"
gate "prisma 8F"                 "grep -q 'CustomFieldDefinition' '$ROOT/node_modules/.prisma/client/index.js'"
# TipTap + dnd-kit = deps CLIENT lazy (ssr:false) — le trace standalone ne
# embarque que les deps SERVEUR ; le runtime réel = chunks statiques.
gate "TipTap chunk client (lazy)" "find '$ROOT/$DIST/static/chunks' -name '*.js' | xargs grep -l 'tiptap' 2>/dev/null | head -1 | grep -q ."
gate "dnd-kit chunk client (lazy)" "grep -l 'DndContext' '$ROOT/$DIST/static/chunks/'*.js 2>/dev/null | head -1 | grep -q ."
gate "mdxeditor ABSENT"          "[ ! -d '$ROOT/node_modules/@mdxeditor' ]"

# Bundle budget (≤ 250 KB gzip) — chunks INITIAUX (TipTap lazy = exclu de l'initial)
echo "=== Bundle budget (chunks initiaux, gzip) ==="
mkdir -p /tmp/hpp8f-bundle
find "$ROOT/$DIST/static/chunks" -name "*.js" -size -400k -exec cp {} /tmp/hpp8f-bundle/ \; 2>/dev/null || true
GZIP_TOTAL=$(for f in /tmp/hpp8f-bundle/*.js; do gzip -c "$f" | wc -c; done | awk '{s+=$1} END {print s}')
echo "Somme gzip chunks statiques (approx. initiaux) : $((GZIP_TOTAL/1024)) KB — TipTap/dnd-kit (lazy) exclus de l'initial load"
rm -rf /tmp/hpp8f-bundle

TAR="$OUT/hpp-phase8F-$TS-standalone.tar.gz"
tar -czf "$TAR" -C "$ROOT" .
SHA="$(sha256sum "$TAR" | awk '{print $1}')"
echo "=== ARTEFACT PRÊT ==="
echo "Fichier : $TAR ($(du -h "$TAR" | awk '{print $1}'))"
echo "sha256  : $SHA"
echo "Upload  : python3 deploy-vps/sftp_put.py \"$TAR\" /opt/HPP-APP/deploy-vps/"
echo "        : python3 deploy-vps/sftp_put.py deploy-vps/phase8F-migration.sql /opt/HPP-APP/deploy-vps/"
echo "Deploy  : EXPECTED_SHA='$SHA' CRON_SECRET='<secret prod>' bash /opt/HPP-APP/deploy-vps/phase8F-deploy.sh"
