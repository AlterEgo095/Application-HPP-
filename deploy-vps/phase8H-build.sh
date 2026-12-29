#!/usr/bin/env bash
# =============================================================================
# phase8H-build.sh — Build production + assemblage standalone whitelist
# (pattern 8D/8G — évite les résidus racine du standalone Next miroir-root)
#
# Sortie :
#   dist/hpp-phase8H-<ts>-standalone.tar.gz + dist/hpp-phase8H-<ts>.sha256
#
# Whitelist assemblée (8D/8G) :
#   server.js · package.json · .next-prod/ (build serveur + static + stub
#   Prisma @prisma/client-<hash> requis par les chunks Turbopack) ·
#   node_modules/ (tracé) · public/ · src/ ·
#   8H+ : deploy-vps/*.sql + deploy-vps/phase8G8D8H-deploy.sh +
#         deploy-vps/pdf-seal-phase3.sha256 + scripts/apply-phase8-migrations.ts
#
# Usage :
#   deploy-vps/phase8H-build.sh              # build + assemblage
#   deploy-vps/phase8H-build.sh --skip-build # assemblage seul (build déjà fait)
#
# ⚠ Mémoire (INC-8H-2) : arrêter le dev server avant build (OOM 137 sinon).
# ⚠ INVARIANT : `prisma db push` INTERDIT — migrations SQL versionnées only.
# =============================================================================
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
SKIP_BUILD=0
[[ "${1:-}" == "--skip-build" ]] && SKIP_BUILD=1

log()  { echo "[build8H] $*"; }
die()  { echo "[build8H] ❌ $*" >&2; exit 1; }

# ---------- 1. Build (optionnel) ----------
if [[ "$SKIP_BUILD" -eq 0 ]]; then
  log "Build HPP_DIST_DIR=.next-prod next build (dev server DOIT être arrêté — INC-8H-2)"
  HPP_DIST_DIR=.next-prod npx next build || die "next build échoué"
else
  log "--skip-build : réutilisation du build .next-prod existant"
fi

# ---------- 2. Gates pré-assemblage ----------
STANDALONE="$ROOT/.next-prod/standalone"
[[ -f "$STANDALONE/server.js" ]]            || die "server.js absent du standalone"
[[ -f "$STANDALONE/package.json" ]]         || die "package.json absent du standalone"
[[ -d "$STANDALONE/.next-prod" ]]           || die ".next-prod absent du standalone"
[[ -f "$STANDALONE/.next-prod/BUILD_ID" ]]  || die "BUILD_ID absent"
# Pattern package.json 8D : cp -r .next/static .next/standalone/.next/ (adapté .next-prod)
# — Next 16 ne copie PAS static dans le standalone automatiquement.
if [[ ! -d "$STANDALONE/.next-prod/static" ]]; then
  log "Copie static → standalone/.next-prod/static (pattern 8D)"
  cp -r "$ROOT/.next-prod/static" "$STANDALONE/.next-prod/static"
fi
[[ -d "$STANDALONE/.next-prod/static" ]]    || die "static absent du standalone (copie échouée)"
[[ -f "$ROOT/public/sw.js" ]]               || die "public/sw.js absent (PWA)"
grep -rq "AssistantChat\|assistant-chat" "$ROOT/src/components/hpp/assistant/" 2>/dev/null \
  || die "code assistant 8D absent de src/"
PRISMA_STUB="$(ls -d "$STANDALONE/.next-prod/node_modules/@prisma/client-"* 2>/dev/null | head -1 || true)"
[[ -n "$PRISMA_STUB" ]] || die "stub Prisma @prisma/client-<hash> absent (INC rehearsal 8D : requis par chunks Turbopack)"
log "Gates OK · stub Prisma : $(basename "$PRISMA_STUB") · BUILD_ID $(cat "$STANDALONE/.next-prod/BUILD_ID")"

# ---------- 3. Assemblage whitelist ----------
ASSEMBLY="$ROOT/dist/hpp8H-root-$TS"
rm -rf "$ASSEMBLY"; mkdir -p "$ASSEMBLY"
log "Assemblage whitelist → $ASSEMBLY"

cp "$STANDALONE/server.js"        "$ASSEMBLY/"
cp "$STANDALONE/package.json"     "$ASSEMBLY/"
cp -r "$STANDALONE/.next-prod"    "$ASSEMBLY/.next-prod"
cp -r "$STANDALONE/node_modules"  "$ASSEMBLY/node_modules"
cp -r "$ROOT/public"              "$ASSEMBLY/public"
cp -r "$ROOT/src"                 "$ASSEMBLY/src"

# 8H+ : migrations SQL + script de déploiement + sceau PDF + runner (bundle auto-suffisant)
mkdir -p "$ASSEMBLY/deploy-vps" "$ASSEMBLY/scripts"
cp "$ROOT"/deploy-vps/phase8C-columns.sql \
   "$ROOT"/deploy-vps/phase8G-migration.sql \
   "$ROOT"/deploy-vps/phase8D-migration.sql \
   "$ROOT"/deploy-vps/phase8D-columns.sql \
   "$ROOT"/deploy-vps/phase8D2-migration.sql \
   "$ROOT"/deploy-vps/phase8H-migration.sql \
   "$ROOT"/deploy-vps/phase8G8D8H-deploy.sh \
   "$ROOT"/deploy-vps/pdf-seal-phase3.sha256 \
   "$ASSEMBLY/deploy-vps/"
cp "$ROOT/scripts/apply-phase8-migrations.ts" "$ASSEMBLY/scripts/"
chmod +x "$ASSEMBLY/deploy-vps/phase8G8D8H-deploy.sh"

# ---------- 4. SECRET-SCAN : interdits absolus dans le bundle ----------
log "SECRET-SCAN (interdits : .env, *.db, *.db-wal, *.db-shm)"
FORBIDDEN="$(find "$ASSEMBLY" \( -name '.env*' -o -name '*.db' -o -name '*.db-wal' -o -name '*.db-shm' \) 2>/dev/null | head -5 || true)"
[[ -z "$FORBIDDEN" ]] || die "SECRET-SCAN ÉCHOUÉ : $FORBIDDEN"

# ---------- 5. Tarball + sha256 ----------
mkdir -p "$ROOT/dist"
TARBALL="$ROOT/dist/hpp-phase8H-$TS-standalone.tar.gz"
log "Tarball → $TARBALL"
tar -czf "$TARBALL" -C "$ASSEMBLY" .
( cd "$ROOT/dist" && sha256sum "$(basename "$TARBALL")" > "hpp-phase8H-$TS.sha256" )
SIZE_MB=$(( $(stat -c%s "$TARBALL") / 1024 / 1024 ))
SHA="$(cut -d' ' -f1 "$ROOT/dist/hpp-phase8H-$TS.sha256")"

# ---------- 6. Vérifications finales du tarball ----------
# NB : capturer la liste AVANT grep — grep -q sort tôt → SIGPIPE tar → pipefail ≠ 0
TARLIST="$(tar -tzf "$TARBALL")"
CHECKS=(
  "./server.js"
  "./public/sw.js"
  "./.next-prod/BUILD_ID"
  "./deploy-vps/phase8H-migration.sql"
  "./deploy-vps/phase8G-migration.sql"
  "./scripts/apply-phase8-migrations.ts"
)
for c in "${CHECKS[@]}"; do
  grep -qx "$c" <<< "$TARLIST" || die "tarball incomplet : $c absent"
done

log "✅ Bundle prêt"
log "   Tarball : $TARBALL ($SIZE_MB MB)"
log "   sha256  : $SHA"
log "   Whitelist : server.js · .next-prod (+static +stub $(basename "$PRISMA_STUB")) · node_modules tracé · public · src · deploy-vps (6 SQL + deploy + seal) · scripts runner"
log "   Prochaine étape : staging rehearsal local port 3009 PUIS phase8G8D8H-deploy.sh (VPS_PASS)"
