#!/usr/bin/env bash
# ============================================================================
# phase8D-build.sh — artefact standalone combiné 8G+8D (pattern 8G éprouvé).
# PRÉ-REQUIS : dev server ARRÊTÉ (INC-8G-6 — 4 Go RAM, build + dev = OOM).
# Usage : bash deploy-vps/phase8D-build.sh
# Sortie : dist/hpp-phase8D-<ts>-standalone.tar.gz + .sha256 + gates SECRET-SCAN
# ============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

TS=$(date -u +%Y%m%dT%H%M%SZ)
ROOT="dist/hpp8D-root-$TS"
TARBALL="dist/hpp-phase8D-$TS-standalone.tar.gz"

if lsof -i :3000 >/dev/null 2>&1; then
  echo "ERREUR : le dev server tourne sur :3000 — l'ARRÊTER d'abord (INC-8G-6)."
  exit 1
fi

echo "[1/6] next build → .next-prod (HPP_DIST_DIR, .next du dev intouché)"
# Purge du standalone précédent (résidus du rehearsal 8G : db/backups/.env copiés)
if [ "${SKIP_BUILD:-0}" != "1" ]; then
  rm -rf .next-prod/standalone
  HPP_DIST_DIR=.next-prod npx next build
else
  echo "SKIP_BUILD=1 — réutilisation du build .next-prod existant"
fi

echo "[2/6] Assemblage root standalone (WHITELIST — Next 16 miroir root à exclure) : $ROOT"
rm -rf "$ROOT"
mkdir -p "$ROOT/.next-prod"
# Layout standalone standard avec distDir=.next-prod :
cp .next-prod/standalone/server.js "$ROOT"/server.js
cp .next-prod/standalone/package.json "$ROOT"/package.json
cp -r .next-prod/standalone/node_modules "$ROOT"/node_modules          # set tracé (232 Mo)
cp -r .next-prod/standalone/.next-prod/server "$ROOT/.next-prod/server" # build serveur
# Stub Prisma généré au build (@prisma/client-<hash>) — requis par les chunks Turbopack
if [ -d ".next-prod/standalone/.next-prod/node_modules" ]; then
  cp -r .next-prod/standalone/.next-prod/node_modules "$ROOT/.next-prod/node_modules"
fi
for f in BUILD_ID required-server-files.json app-path-routes-manifest.json build-manifest.json routes-manifest.json prerender-manifest.json; do
  if [ -f ".next-prod/standalone/.next-prod/$f" ]; then cp ".next-prod/standalone/.next-prod/$f" "$ROOT/.next-prod/$f"; fi
done
cp -r .next-prod/static "$ROOT/.next-prod/static"                       # chunks client frais
cp -r public "$ROOT"/public
cp -r src "$ROOT"/src
# Double ceinture : purge de tout résidu interdit malgré la whitelist
rm -rf "$ROOT"/.env* "$ROOT"/db "$ROOT"/backups "$ROOT"/uploads "$ROOT"/upload \
       "$ROOT"/invoices "$ROOT"/dist "$ROOT"/test-results 2>/dev/null || true

echo "[3/6] Tarball : $TARBALL"
tar -czf "$TARBALL" -C "$ROOT" .

echo "[4/6] sha256"
sha256sum "$TARBALL" | tee "dist/hpp-phase8D-$TS.sha256"

echo "[5/6] SECRET-SCAN (.env / *.db absents de l'artefact)"
if tar -tzf "$TARBALL" | grep -E '(^|/)\.env($|\.)|\.db($|-wal|-shm)$|\.db-'; then
  echo "SECRET-SCAN : ÉCHEC — secret/DB dans l'artefact"
  exit 1
fi
echo "SECRET-SCAN : OK"

echo "[6/6] Gates structures (server.js + sw.js + chunk assistant)"
# NB : grep -q directement sur le pipe tar → SIGPIPE + pipefail = faux échec.
tar -tzf "$TARBALL" > /tmp/hpp-tarball-list.$$.txt
if ! grep -q "^\./server\.js" /tmp/hpp-tarball-list.$$.txt; then echo "gate server.js ÉCHOUÉE"; exit 1; fi
if ! grep -q "^\./public/sw\.js" /tmp/hpp-tarball-list.$$.txt; then echo "gate sw.js ÉCHOUÉE"; exit 1; fi
if ! grep -q "assistant" /tmp/hpp-tarball-list.$$.txt; then echo "gate chunk assistant ÉCHOUÉE"; exit 1; fi
if grep -qE "(^|/)\.env($|\.)" /tmp/hpp-tarball-list.$$.txt; then echo "gate .env ÉCHOUÉE"; exit 1; fi
rm -f /tmp/hpp-tarball-list.$$.txt
echo "GATES : OK"
echo "ARTEFACT : $TARBALL"
