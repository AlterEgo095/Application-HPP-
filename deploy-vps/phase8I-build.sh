#!/usr/bin/env bash
# =============================================================================
# phase8I-build.sh — Build production + assemblage standalone (pattern 8H)
#
# Sortie :
#   dist/hpp-phase8I-<ts>-standalone.tar.gz + dist/hpp-phase8I-<ts>.sha256
#
# Whitelist (pattern 8H) : server.js · package.json · .next-prod/ (build serveur
# + static + stub Prisma @prisma/client-<hash>) · node_modules/ (tracé) ·
# public/ · src/ · deploy-vps/ (SQL + phase8I-deploy.sh + pdf-seal) ·
# scripts/apply-phase8-migrations.ts
#
# Usage :
#   deploy-vps/phase8I-build.sh              # build + assemblage
#   deploy-vps/phase8I-build.sh --skip-build # assemblage seul (build déjà fait)
#
# ⚠ Mémoire (INC-8H-2 + INC-8I-2) : arrêter le dev server avant build (OOM).
# ⚠ INVARIANT : `prisma db push` INTERDIT — migrations SQL versionnées only.
# ⚠ SECRET-SCAN : le .env local (NVIDIA_API_KEY) ne doit JAMAIS entrer dans le
#   bundle — la clé va au VPS via phase8I-deploy.sh (env var), pas via tarball.
# =============================================================================
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
SKIP_BUILD=0
[[ "${1:-}" == "--skip-build" ]] && SKIP_BUILD=1

log()  { echo "[build8I] $*"; }
die()  { echo "[build8I] ❌ $*" >&2; exit 1; }

# ---------- 1. Build (optionnel) ----------
if [[ "$SKIP_BUILD" -eq 0 ]]; then
  log "Build HPP_DIST_DIR=.next-prod next build (dev server DOIT être arrêté — INC-8H-2/8I-2)"
  # Le dev server local est tué ici si actif (sécurité mémoire)
  pkill -f "next dev" 2>/dev/null && sleep 2 || true
  NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=3072}" HPP_DIST_DIR=.next-prod npx next build \
    || die "next build échoué"
else
  log "--skip-build : réutilisation du build .next-prod existant"
fi

# ---------- 2. Gates pré-assemblage ----------
STANDALONE="$ROOT/.next-prod/standalone"
[[ -f "$STANDALONE/server.js" ]]            || die "server.js absent du standalone"
[[ -f "$STANDALONE/package.json" ]]         || die "package.json absent du standalone"
[[ -d "$STANDALONE/.next-prod" ]]           || die ".next-prod absent du standalone"
[[ -f "$STANDALONE/.next-prod/BUILD_ID" ]]  || die "BUILD_ID absent"
# Pattern package.json 8D : copie static (Next 16 ne la copie pas seul)
if [[ ! -d "$STANDALONE/.next-prod/static" ]]; then
  log "Copie static → standalone/.next-prod/static (pattern 8D)"
  cp -r "$ROOT/.next-prod/static" "$STANDALONE/.next-prod/static"
fi
[[ -d "$STANDALONE/.next-prod/static" ]]    || die "static absent du standalone (copie échouée)"
[[ -f "$ROOT/public/sw.js" ]]               || die "public/sw.js absent (PWA)"
# Gate 8I : code assistant + provider NVIDIA présents, SDK legacy éliminé
grep -rq "hpp-llm-provider" "$ROOT/src/lib/hpp-ai-assistant.ts" \
  || die "adapter hpp-llm-provider absent de hpp-ai-assistant.ts (swap 8I incomplet)"
grep -q "NVIDIA_BASE_URL" "$ROOT/src/lib/hpp-llm-provider.ts" \
  || die "provider NVIDIA absent (hpp-llm-provider.ts)"
[[ -f "$ROOT/src/components/hpp/assistant/assistant-chat.tsx" ]] || die "assistant-chat absent"
grep -q "react-markdown" "$ROOT/src/components/hpp/assistant/assistant-chat.tsx" \
  || die "rendu markdown 8I absent de assistant-chat.tsx"
if grep -rl "from 'z-ai-web-dev-sdk'" "$ROOT/src" >/dev/null 2>&1; then
  die "import actif z-ai-web-dev-sdk résiduel dans src/ (dérive D-P8-1)"
fi
PRISMA_STUB="$(ls -d "$STANDALONE/.next-prod/node_modules/@prisma/client-"* 2>/dev/null | head -1 || true)"
[[ -n "$PRISMA_STUB" ]] || die "stub Prisma client-<hash> absent (INC rehearsal 8D)"
log "Gates OK · stub Prisma : $(basename "$PRISMA_STUB") · BUILD_ID $(cat "$STANDALONE/.next-prod/BUILD_ID")"

# ---------- 2bis. COMPLÉTAGE node_modules (INC-8I-2) ----------
# Le trace nft de Next 16 + Turbopack copie des sous-ensembles parfois
# incomplets (lru-cache 11.6.8/index.min.js, sharp, fontkit…) — tout package
# plus petit dans le standalone que sur l'arbre réel est recopié EN ENTIER.
log "Complétage node_modules standalone (INC-8I-2 — sous-ensembles Turbopack)…"
# INC-8I-3 : les stubs @prisma/client-<hash> et .prisma sont générés PAR LE BUILD
# — jamais recopiés depuis la racine (le complétage avait détruit le stub).
COMPLETED=0
while IFS= read -r -d '' pkg; do
  rel="${pkg#$ROOT/node_modules/}"
  [[ "$rel" == "@prisma"* || "$rel" == ".prisma"* || "$rel" == "@prisma" ]] && continue
  dest="$STANDALONE/.next-prod/node_modules/$rel"
  if [[ -d "$dest" ]]; then
    s1="$(du -sb "$dest" 2>/dev/null | cut -f1 || echo 0)"
    s2="$(du -sb "$pkg" 2>/dev/null | cut -f1 || echo 0)"
    if [[ -n "$s1" && -n "$s2" && "$s2" -gt "$((s1 * 11 / 10))" ]]; then
      rm -rf "$dest"; cp -r "$pkg" "$dest"; COMPLETED=$((COMPLETED+1))
    fi
  fi
done < <(find "$ROOT/node_modules" -mindepth 1 -maxdepth 2 -type d -print0)
log "Complétage : $COMPLETED package(s) recopié(s) en entier (stub @prisma préservé)"

# ---------- 3. Assemblage whitelist ----------
ASSEMBLY="$ROOT/dist/hpp8I-root-$TS"
rm -rf "$ASSEMBLY"; mkdir -p "$ASSEMBLY"
log "Assemblage whitelist → $ASSEMBLY"

cp "$STANDALONE/server.js"        "$ASSEMBLY/"
cp "$STANDALONE/package.json"     "$ASSEMBLY/"
cp -r "$STANDALONE/.next-prod"    "$ASSEMBLY/.next-prod"
cp -r "$STANDALONE/node_modules"  "$ASSEMBLY/node_modules"
cp -r "$ROOT/public"              "$ASSEMBLY/public"
cp -r "$ROOT/src"                 "$ASSEMBLY/src"

mkdir -p "$ASSEMBLY/deploy-vps" "$ASSEMBLY/scripts"
cp "$ROOT"/deploy-vps/phase8C-columns.sql \
   "$ROOT"/deploy-vps/phase8G-migration.sql \
   "$ROOT"/deploy-vps/phase8D-migration.sql \
   "$ROOT"/deploy-vps/phase8D-columns.sql \
   "$ROOT"/deploy-vps/phase8D2-migration.sql \
   "$ROOT"/deploy-vps/phase8H-migration.sql \
   "$ROOT"/deploy-vps/phase8G8D8H-deploy.sh \
   "$ROOT"/deploy-vps/phase8I-deploy.sh \
   "$ROOT"/deploy-vps/pdf-seal-phase3.sha256 \
   "$ASSEMBLY/deploy-vps/"
cp "$ROOT/scripts/apply-phase8-migrations.ts" "$ASSEMBLY/scripts/"
chmod +x "$ASSEMBLY/deploy-vps/phase8I-deploy.sh"

# ---------- 4. SECRET-SCAN : interdits absolus dans le bundle ----------
log "SECRET-SCAN (interdits : .env, *.db, *.db-wal, *.db-shm, clé NVIDIA en clair)"
FORBIDDEN="$(find "$ASSEMBLY" \( -name '.env*' -o -name '*.db' -o -name '*.db-wal' -o -name '*.db-shm' \) 2>/dev/null | head -5 || true)"
[[ -z "$FORBIDDEN" ]] || die "SECRET-SCAN ÉCHOUÉ : $FORBIDDEN"
# la clé réelle ne doit JAMAIS être embarquée dans le code/bundle
if grep -rq "nvapi-" --include='*.js' --include='*.ts' --include='*.tsx' "$ASSEMBLY/src" "$ASSEMBLY/.next-prod/server" 2>/dev/null; then
  die "SECRET-SCAN : pattern clé NVIDIA détecté dans le bundle"
fi

# ---------- 5. Tarball + sha256 ----------
mkdir -p "$ROOT/dist"
TARBALL="$ROOT/dist/hpp-phase8I-$TS-standalone.tar.gz"
log "Tarball → $TARBALL"
tar -czf "$TARBALL" -C "$ASSEMBLY" .
( cd "$ROOT/dist" && sha256sum "$(basename "$TARBALL")" > "hpp-phase8I-$TS.sha256" )
SIZE_MB=$(( $(stat -c%s "$TARBALL") / 1024 / 1024 ))
SHA="$(cut -d' ' -f1 "$ROOT/dist/hpp-phase8I-$TS.sha256")"

# ---------- 6. Vérifications finales du tarball ----------
TARLIST="$(tar -tzf "$TARBALL")"
CHECKS=(
  "./server.js"
  "./public/sw.js"
  "./.next-prod/BUILD_ID"
  "./deploy-vps/phase8I-deploy.sh"
  "./deploy-vps/phase8H-migration.sql"
  "./src/lib/hpp-llm-provider.ts"
  "./src/components/hpp/assistant/assistant-chat.tsx"
  "./scripts/apply-phase8-migrations.ts"
)
for f in server.js .next-prod/BUILD_ID public/sw.js \
         deploy-vps/phase8I-deploy.sh \
         src/lib/hpp-llm-provider.ts \
         src/components/hpp/assistant/assistant-chat.tsx \
         scripts/apply-phase8-migrations.ts; do
  grep -qx "./$f" <<< "$TARLIST" || die "tarball incomplet : $f absent"
done
# INC-8I-3 : le stub Prisma hashé DOIT survivre au complétage
STUB_IN_TAR="$(grep -oE "\./\.next-prod/node_modules/@prisma/client-[0-9a-f]+" <<< "$TARLIST" | head -1)"
[[ -n "$STUB_IN_TAR" ]] || die "tarball : stub Prisma client-<hash> ABSENT (complétage a écrasé le stub ?)"
log "Stub Prisma présent dans le tarball : $STUB_IN_TAR"
# le tarball ne contient AUCUN .env / .db (double garde)
if grep -qx "\./\.env" <<< "$TARLIST" || grep -q "\.db" <<< "$TARLIST"; then
  die "tarball contient un secret (double garde)"
fi

log "✅ Bundle prêt"
log "   Tarball : $TARBALL ($SIZE_MB MB)"
log "   sha256  : $SHA"
log "   Whitelist : server.js · .next-prod (+static +stub) · node_modules tracé · public · src · deploy-vps · scripts runner"
log "   Prochaine étape : phase8I-deploy.sh sur le VPS (VPS_PASS + NVIDIA_API_KEY env)"
