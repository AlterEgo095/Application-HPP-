#!/usr/bin/env bash
# =============================================================================
# build-standalone.sh — packaging standalone HPP (INC-2 / INC-2bis / INC-10-proof)
# =============================================================================
# Recrée la procédure éprouvée Phases 2-7 en une seule commande idempotente.
# Leçons INC-2/2bis/10 appliquées :
#   1. le chemin des statics est DÉRIVÉ de required-server-files.json
#      (config.distDir compilé), jamais codé en dur ;
#   2. purge du dossier parasite .next/ dans le standalone ;
#   3. copie de public/ (le standalone Next ne l'inclut pas) ;
#   4. tarball + sha256 imprimés pour le procès-verbal de déploiement.
#
# USAGE (racine du projet) :
#   bash deploy-vps/build-standalone.sh [label]
#   → HPP_DIST_DIR=.next-prod par défaut (convention Phase 7+, INC-10)
# Sortie : hpp-<label>-<ts>.tar.gz + sha256 — à uploader via deploy-vps/sftp_put.py
# =============================================================================
set -euo pipefail

DIST="${HPP_DIST_DIR:-.next-prod}"
LABEL="${1:-standalone}"
cd "$(dirname "$0")/.."

echo "[1/6] Build production (distDir=${DIST})"
HPP_DIST_DIR="${DIST}" bunx next build

echo "[2/6] Vérification du distDir compilé (leçon INC-2bis : jamais de chemin en dur)"
BAKED="$(node -e "console.log(require('./${DIST}/required-server-files.json').config.distDir)")"
echo "    distDir bake = ${BAKED} (attendu ${DIST})"
if [ "${BAKED}" != "${DIST}" ]; then
  echo "ERREUR: distDir compilé (${BAKED}) ≠ attendu (${DIST}) — ABANDON." >&2
  exit 1
fi

echo "[3/6] Statics → standalone/${BAKED}/static + purge parasite .next/"
rm -rf "${DIST}/standalone/${BAKED}/static" "${DIST}/standalone/.next"
mkdir -p "${DIST}/standalone/${BAKED}"
cp -r "${DIST}/static" "${DIST}/standalone/${BAKED}/static"
test -d "${DIST}/standalone/${BAKED}/static/chunks" || { echo "ERREUR: chunks absent après copie." >&2; exit 1; }

echo "[4/6] public/ → standalone/public"
rm -rf "${DIST}/standalone/public"
cp -r public "${DIST}/standalone/public"

echo "[4b/6] Déps externalisées (closure jsdom/isomorphic-dompurify) → standalone/node_modules"
# INC-8J-SEC-2bis : le file tracing de Turbopack copie ces paquets de façon PARTIELLE
# (jsdom → require de lru-cache@ESM subpath absent du standalone → 500 sur les routes
# sanitize : text-templates, emails, notes). Copie déterministe des paquets complets.
for p in jsdom isomorphic-dompurify dompurify @exodus/bytes bcp-47 bcp-47-match character-entities \
         data-urls decimal.js html-encoding-sniffer is-potential-custom-element-name lru-cache \
         parse5 parse5-parser-stream saxes tough-cookie undici w3c-xmlserializer webidl-conversions \
         whatwg-mimetype whatwg-url xml-name-validator; do
  if [ -d "node_modules/$p" ]; then
    rm -rf "${DIST}/standalone/node_modules/$p"
    cp -a "node_modules/$p" "${DIST}/standalone/node_modules/$p"
  fi
done
test -f "${DIST}/standalone/node_modules/lru-cache/dist/esm/node/index.min.js" \
  || { echo "ERREUR: lru-cache incomplet après copie — ABANDON." >&2; exit 1; }
echo "    closure jsdom copiée (lru-cache/esm OK)"

echo "[5/6] Tarball (+ garde artefact : static/public obligatoires)"
STATIC_COUNT="$(find "${DIST}/standalone/${BAKED}/static" -type f 2>/dev/null | wc -l)"
[[ "${STATIC_COUNT}" -ge 50 ]] || { echo "ERREUR: static/ incomplet dans le standalone (${STATIC_COUNT} fichiers) — ABANDON." >&2; exit 1; }
[[ -f "${DIST}/standalone/public/sw.js" ]] || { echo "ERREUR: public/sw.js absent du standalone — ABANDON." >&2; exit 1; }
echo "    garde artefact OK (static=${STATIC_COUNT} fichiers)"
TS="$(date +%Y%m%d-%H%M%S)"
TAR="hpp-${LABEL}-${TS}.tar.gz"
# Exclusions : artefacts tar précédents et dossier dist/ (le standalone embarque une copie
# du dossier projet — sans exclusion, chaque tarball contiendrait les précédents, x2 à chaque build).
tar -czf "${TAR}" -C "${DIST}/standalone" --exclude='*.tar.gz' --exclude='./dist' .

echo "[6/6] Empreinte (procès-verbal de déploiement)"
ls -l "${TAR}"
sha256sum "${TAR}"
echo "OK — uploader : VPS_PASS='...' python3 deploy-vps/sftp_put.py ${TAR} /home/aenews/${TAR}"
