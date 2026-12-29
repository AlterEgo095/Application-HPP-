#!/bin/bash
# Build + assemblage HPP Phase 7 — corrige INC-10 (static au bon chemin distDir).
# Usage: bash deploy-vps/build-phase7.sh
set -e
cd /home/z/my-project

echo "1. build (HPP_DIST_DIR=.next-prod — n'écrase PAS le .next du dev server)"
HPP_DIST_DIR=.next-prod npx next build

echo "2. nettoyage du résidu .next parasite (INC-10)"
rm -rf .next-prod/standalone/.next

echo "3. static au bon endroit : standalone/.next-prod/static (distDir=./.next-prod relatif au standalone)"
rm -rf .next-prod/standalone/.next-prod/static
cp -r .next-prod/static .next-prod/standalone/.next-prod/static

echo "4. public/"
rm -rf .next-prod/standalone/public
cp -r public .next-prod/standalone/

echo "5. tarball"
tar czf /tmp/hpp-phase7-standalone.tar.gz -C .next-prod/standalone .
ls -lh /tmp/hpp-phase7-standalone.tar.gz
sha256sum /tmp/hpp-phase7-standalone.tar.gz

echo "6. upload"
VPS_PASS="${VPS_PASS:?VPS_PASS requis via env (jamais commité)}" python3 deploy-vps/sftp_put.py /tmp/hpp-phase7-standalone.tar.gz /tmp/hpp-phase7-standalone.tar.gz

echo "OK — déploiement : swap + pm2 restart (voir PHASE_7_NOTES.md §Déploiement)"
