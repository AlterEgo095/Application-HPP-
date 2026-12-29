#!/usr/bin/env bash
# backup.sh — sauvegarde quotidienne cohérente de la base SQLite HPP QR (modèle serveur).
# - Utilise l'API .backup de SQLite (cohérence transactionnelle).
# - Rétention 14 jours.
# - Cron recommandé (aenews) : 30 3 * * * /opt/HPP-QR/scripts/backup.sh >> /opt/HPP-QR/logs/backup.log 2>&1
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/HPP-QR}"
BACKUP_DIR="${BACKUP_DIR:-/opt/HPP-QR/backups}"
DB="${APP_DIR}/db/custom.db"
DATE="$(date +%Y%m%d-%H%M%S)"
OUT="${BACKUP_DIR}/hpp-qr-${DATE}.db"

mkdir -p "${BACKUP_DIR}"

if [ ! -f "${DB}" ]; then
  echo "[$(date)] WARN: base introuvable (${DB})" >&2
  exit 0
fi

if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "${DB}" ".backup '${OUT}'"
else
  cp "${DB}" "${OUT}"
fi
gzip -f "${OUT}"

# Rétention 14 jours
find "${BACKUP_DIR}" -name "hpp-qr-*.db.gz" -mtime +14 -delete

echo "[$(date)] OK sauvegarde : ${OUT}.gz"
