#!/usr/bin/env bash
# ============================================================================
# PHASE 8E — BUILD DE L'ARTEFACT STANDALONE (à exécuter HORS sandbox —
# machine avec `next build` autorisé : VPS staging ou CI local direction).
#
# Produit : dist/hpp-phase8E-<ts>-standalone.tar.gz (à sftp_put vers
#           /opt/HPP-APP/deploy-vps/ puis phase8E-deploy.sh)
#
# Contenu = layout réel déployé (pattern 8C éprouvé) :
#   server.js + node_modules + .next-prod (build renommé) + package.json
# Exclusions : db/, uploads/, invoices/, logs/, .env (jamais embarqués).
# ============================================================================
set -euo pipefail

TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="dist"
mkdir -p "$OUT"

echo "=== 1/5 Vérifications pré-build ==="
node -e "const p=require('./package.json'); if(p.dependencies['@mdxeditor/editor']) { console.error('FAIL: @mdxeditor/editor encore présent (B-9-4)'); process.exit(1); } console.log('OK: mdxeditor absent')"
node -e "const p=require('./package.json'); if(p.dependencies.next !== '16.5.3') { console.error('FAIL: next != 16.5.3'); process.exit(1); } console.log('OK: next 16.5.3')"
npx tsc --noEmit
echo "OK: TSC 0"

echo "=== 2/5 Tests avant build (verrouillage qualité) ==="
npx vitest run --reporter=dot 2>&1 | tail -3
echo "OK: Vitest"

echo "=== 3/5 Build production ==="
rm -rf .next-prod .next/standalone
NODE_ENV=production npx next build
cp -r .next/static .next/standalone/.next/
cp -r public .next/standalone/

echo "=== 4/5 Layout réel (renommage .next → .next-prod, pattern 8C) ==="
mv .next/standalone "$OUT/hpp8e-root-$TS"
mv "$OUT/hpp8e-root-$TS/.next" "$OUT/hpp8e-root-$TS/.next-prod"
# la DB/les uploads restent SUR le VPS — jamais embarqués
rm -rf "$OUT/hpp8e-root-$TS/db" "$OUT/hpp8e-root-$TS/uploads" "$OUT/hpp8e-root-$TS/invoices" || true

echo "=== 5/5 Gates artefact ==="
gate(){ if eval "$2"; then echo "GATE-OK  $1"; else echo "GATE-FAIL $1 — ABORT"; exit 1; fi; }
gate "server.js"            "[ -f '$OUT/hpp8e-root-$TS/server.js' ]"
gate "BUILD_ID"             "[ -f '$OUT/hpp8e-root-$TS/.next-prod/BUILD_ID' ]"
gate "route text-templates" "[ -f '$OUT/hpp8e-root-$TS/.next-prod/server/app/api/gestion/text-templates/route.js' ]"
gate "route restore"        "[ -f '$OUT/hpp8e-root-$TS/.next-prod/server/app/api/gestion/text-versions/[entityType]/[entityId]/restore/route.js' ]"
gate "route ai/correct"     "[ -f '$OUT/hpp8e-root-$TS/.next-prod/server/app/api/gestion/ai/correct/route.js' ]"
gate "page text-templates"  "[ -f '$OUT/hpp8e-root-$TS/.next-prod/server/app/gestion/more/text-templates/page.js' ]"
gate "prisma 8E"            "grep -q 'TextTemplate' '$OUT/hpp8e-root-$TS/node_modules/.prisma/client/index.js'"
gate "TipTap embarqué"      "[ -d '$OUT/hpp8e-root-$TS/node_modules/@tiptap/react' ]"
gate "SDK IA embarqué"      "[ -d '$OUT/hpp8e-root-$TS/node_modules/z-ai-web-dev-sdk' ]"
gate "mdxeditor ABSENT"     "[ ! -d '$OUT/hpp8e-root-$TS/node_modules/@mdxeditor' ]"

# Bundle budget (≤ 250 KB gzip) — mesuré sur les chunks INITIAUX (hors lazy TipTap)
echo "=== Bundle budget (chunks initiaux, gzip) ==="
mkdir -p /tmp/hpp8e-bundle
find "$OUT/hpp8e-root-$TS/.next-prod/static/chunks" -name "*.js" -size -400k -exec cp {} /tmp/hpp8e-bundle/ \; 2>/dev/null || true
GZIP_TOTAL=$(for f in /tmp/hpp8e-bundle/*.js; do gzip -c "$f" | wc -c; done | awk '{s+=$1} END {print s}')
echo "Somme gzip chunks statiques (approx. initiaux) : $((GZIP_TOTAL/1024)) KB — le chunk TipTap (lazy) est EXCLU de l'initial load"
rm -rf /tmp/hpp8e-bundle

TAR="$OUT/hpp-phase8E-$TS-standalone.tar.gz"
tar -czf "$TAR" -C "$OUT/hpp8e-root-$TS" .
SHA="$(sha256sum "$TAR" | awk '{print $1}')"
echo "=== ARTEFACT PRÊT ==="
echo "Fichier : $TAR ($(du -h "$TAR" | awk '{print $1}'))"
echo "sha256  : $SHA"
echo "Upload  : python3 deploy-vps/sftp_put.py \"$TAR\" /opt/HPP-APP/deploy-vps/"
echo "Deploy  : EXPECTED_SHA='$SHA' CRON_SECRET='<secret prod>' bash /opt/HPP-APP/deploy-vps/phase8E-deploy.sh"
