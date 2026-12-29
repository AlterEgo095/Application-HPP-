#!/usr/bin/env bash
# ============================================================================
# HPP — Purge disque VPS — DÉCISION DIRECTION « Option A » (2026-12-22)
# Cible : usage disque < 70 % (audit : 140 G / 193 G = 73 %).
#
# Autorisations explicites de la direction :
#   A1. Purge complète snapd (révisions désactivées + caches ; --snap-full pour
#       désinstaller les snaps actifs — désactivé par défaut, risqué).
#   A2. Docker builder prune (cache de build) + images dangling.
#   A3. Backups obsolètes des AUTRES applications (> 30 jours) — HPP-QR exclus
#       (rétention propre 14 j gérée par son backup.sh).
#
# SÉCURITÉ :
#   - DRY-RUN par défaut : aucun changement sans `--apply`.
#   - Jamais : volumes Docker (mailcow/minio/penpot = données), conteneurs,
#     /opt/HPP-QR, /opt/HPP, bases de données actives, journaux d'app.
# Usage :
#   sudo bash disk-cleanup-optionA.sh            # rapport seul (dry-run)
#   sudo bash disk-cleanup-optionA.sh --apply    # exécute la purge
# ============================================================================
set -u

APPLY=0
SNAP_FULL=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --snap-full) SNAP_FULL=1 ;;
    *) echo "Argument inconnu : $arg (attendus : --apply, --snap-full)" && exit 2 ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then echo "ERREUR : à exécuter en root (sudo)." >&2; exit 1; fi

echo "==================================================================="
echo " HPP — Purge disque Option A — $(date '+%F %T %Z')"
echo " Mode : $([ "$APPLY" = 1 ] && echo 'APPLY (exécution réelle)' || echo 'DRY-RUN (rapport seul)')"
echo "==================================================================="

df_report() {
  echo "--- Usage disque ---"
  df -h / | awk 'NR==1 || NR==2'
}
df_report
BEFORE_PCT=$(df --output=pcent / | tail -1 | tr -dc '0-9')

TOTAL_FREED=0

freed_mb() { # sert du stderr de du pour éviter le bruit
  "$@" 2>/dev/null | tail -1
}

echo
echo "=== A1. snapd (révisions désactivées + caches) ==="
if command -v snap >/dev/null 2>&1; then
  # Révisions désactivées (détachées) — purge autorisée
  DISABLED=$(snap list --all 2>/dev/null | awk '$NF == "disabled" {print $1, $3}')
  if [ -n "$DISABLED" ]; then
    echo "$DISABLED" | while read -r name rev; do
      echo "  snap désactivé détecté : $name r$rev"
      if [ "$APPLY" = 1 ]; then snap remove "$name" --revision="$rev" && echo "    → supprimé"; fi
    done
  else
    echo "  aucune révision snap désactivée"
  fi
  if [ "$APPLY" = 1 ]; then
    snap set system refresh.retain=2 2>/dev/null && echo "  refresh.retain=2 posé (conserve 2 révisions)"
    CACHE_MB=$(du -sm /var/lib/snapd/cache 2>/dev/null | awk '{print $1}')
    echo "  cache snapd : ${CACHE_MB:-0} Mo → purge"
    rm -rf /var/lib/snapd/cache/* 2>/dev/null
    rm -rf /var/lib/snapd/assertions/* 2>/dev/null || true
  else
    CACHE_MB=$(du -sm /var/lib/snapd/cache 2>/dev/null | awk '{print $1}')
    echo "  cache snapd : ${CACHE_MB:-0} Mo (purgeable)"
  fi
  if [ "$SNAP_FULL" = 1 ] && [ "$APPLY" = 1 ]; then
    echo "  [--snap-full] désinstallation des snaps actifs DEMANDÉE :"
    snap list 2>/dev/null | tail -n +2 | awk '$1 !~ /^(core|core18|core20|core22|core24|snapd)$/' | awk '{print $1}' | while read -r s; do
      echo "    snap remove $s"; snap remove "$s" 2>/dev/null || echo "    (échec — conservé)"
    done
  else
    echo "  snaps actifs conservés (passer --snap-full --apply pour purger tout snapd)"
    snap list 2>/dev/null | tail -n +2 | awk '{printf "    %s %s\n", $1, $2}'
  fi
else
  echo "  snapd absent — rien à faire"
fi

echo
echo "=== A2. Docker (builder prune + images dangling) — volumes et conteneurs PRÉSERVÉS ==="
if command -v docker >/dev/null 2>&1; then
  BUILD_MB=$(docker system df --format '{{.Type}} {{.Size}}' 2>/dev/null | awk '$1=="Build" {print $2}')
  echo "  cache builder actuel : ${BUILD_MB:-n/a}"
  if [ "$APPLY" = 1 ]; then
    docker builder prune -af 2>&1 | tail -1 | sed 's/^/  /'
    docker image prune -f 2>&1 | tail -1 | sed 's/^/  /'
  else
    echo "  (dry-run) builder prune -af + image prune -f exécutables"
  fi
else
  echo "  docker absent — rien à faire"
fi

echo
echo "=== A3. Backups obsolètes (> 30 jours) des AUTRES applications ==="
# HPP-QR est exclu (rétention propre). Cibles : fichiers d'archive datés sous
# /opt et /var/backups. Mailcow : backups dans /var/backups/mailcow-* uniquement
# (jamais les volumes).
FIND_ROOTS="/opt /var/backups"
PATTERNS='\( -name "*.sql.gz" -o -name "*.db.gz" -o -name "*.tar.gz" -o -name "*.tgz" -o -name "*.backup.gz" -o -name "*.dump.gz" \)'
CANDIDATES=$(find $FIND_ROOTS -type f $PATTERNS -mtime +30 \
  ! -path "/opt/HPP-QR/*" ! -path "/opt/HPP/*" ! -path "/opt/HPP-APP/*" 2>/dev/null)
TOTAL_CAND=$(echo "$CANDIDATES" | grep -c . 2>/dev/null || true)
CAND_SIZE=$( [ -n "$CANDIDATES" ] && du -csm $CANDIDATES 2>/dev/null | tail -1 | awk '{print $1}' || echo 0)
echo "  candidats (>30j, hors HPP) : ${TOTAL_CAND:-0} fichier(s), ${CAND_SIZE:-0} Mo"
if [ -n "$CANDIDATES" ]; then
  echo "$CANDIDATES" | head -30 | sed 's/^/    /'
  [ "$(echo "$CANDIDATES" | wc -l)" -gt 30 ] && echo "    … (+$(( $(echo "$CANDIDATES" | wc -l) - 30 )) autres)"
fi
if [ "$APPLY" = 1 ] && [ -n "$CANDIDATES" ]; then
  # shellcheck disable=SC2086
  echo "$CANDIDATES" | while IFS= read -r f; do rm -f -- "$f" && echo "    supprimé : $f"; done
fi

echo
echo "=== Bonus sûrs (journaux système + caches apt + /tmp) ==="
JOURNAL_SIZE=$(journalctl --disk-usage 2>/dev/null | grep -oE '[0-9.]+[GM]' | head -1)
echo "  journaux systemd : ${JOURNAL_SIZE:-n/a} → vacuum 200 Mo"
[ "$APPLY" = 1 ] && journalctl --vacuum-size=200M >/dev/null 2>&1 && echo "    vacuum appliqué"
echo "  apt cache : $(du -sm /var/cache/apt 2>/dev/null | awk '{print $1}' || echo 0) Mo"
[ "$APPLY" = 1 ] && apt-get clean 2>/dev/null && echo "    apt clean appliqué"
TMP_MB=$(du -sm /tmp 2>/dev/null | awk '{print $1}')
echo "  /tmp : ${TMP_MB:-0} Mo (fichiers > 7 jours purgeables)"
[ "$APPLY" = 1 ] && find /tmp -mindepth 1 -maxdepth 1 -atime +7 -exec rm -rf -- {} + 2>/dev/null && echo "    /tmp purgé (>7j)"

echo
echo "==================================================================="
df_report
AFTER_PCT=$(df --output=pcent / | tail -1 | tr -dc '0-9')
echo " Avant : ${BEFORE_PCT}%   Après : ${AFTER_PCT}%   Cible : < 70 %"
if [ "$APPLY" = 1 ] && [ "$AFTER_PCT" -ge 70 ]; then
  echo
  echo " Cible non atteinte — options complémentaires à discuter avec la direction :"
  echo "  - --snap-full --apply (désinstalle les snaps actifs)"
  echo "  - révision des images Docker inutilisées (docker image prune -a — à valider app par app)"
  echo "  - déplacement des backups offsite (B2/R2) puis purge locale"
fi
echo "==================================================================="
