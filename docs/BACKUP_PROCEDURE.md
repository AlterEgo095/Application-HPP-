# BACKUP_PROCEDURE.md — Sauvegarde et restauration des 2 apps HPP

> Périmètre : `qr.hpph.net` (scellé — lecture seule) + `hpph.net` + staging.
> Destinations : disque local `/opt/backups/hpp/` (rétention 30 j). Offsite Cloudflare R2 **en attente de credentials** (décision A-3) — une ligne rclone activera la réplication.

## 1. Ce qui est sauvegardé

| Source | Type | Fréquence |
|---|---|---|
| `/opt/HPP-APP/db/custom.db` | SQLite PROD (`sqlite3 .backup` hot, sans lock) | horaire |
| `/opt/HPP-APP-staging/db/custom-dev.db` | SQLite staging | horaire |
| `/opt/HPP-QR/data/hpp.db` | SQLite QR (copie read-only, l'app scellée n'est jamais touchée) | horaire |
| `/opt/HPP-APP/uploads/` | documents clients (tar) | horaire |
| `/opt/HPP-APP/.env` | secrets (VAPID, JWT, TOTP) — **chmod 600** | quotidien |

## 2. Script de sauvegarde — `/opt/HPP-APP/scripts/backup.sh`

```bash
#!/bin/bash
set -euo pipefail
TS=$(date +%Y%m%d-%H%M)
DEST=/opt/backups/hpp
mkdir -p "$DEST"
# 1) Snapshot SQLite cohérents (méthode .backup, sûre en WAL)
sqlite3 /opt/HPP-APP/db/custom.db ".backup '$DEST/app-custom-$TS.db'"
sqlite3 /opt/HPP-APP-staging/db/custom-dev.db ".backup '$DEST/staging-custom-dev-$TS.db'" 2>/dev/null || true
cp /opt/HPP-QR/data/hpp.db "$DEST/qr-hpp-$TS.db"            # read-only copy
# 2) Uploads
tar czf "$DEST/app-uploads-$TS.tar.gz" -C /opt/HPP-APP uploads
# 3) Env (quotidien à 04:00)
if [ "$(date +%H)" = "04" ]; then cp /opt/HPP-APP/.env "$DEST/app-env-$TS.bak"; fi
# 4) Checksums + rétention 30 j
(cd "$DEST" && sha256sum *-"$TS".* > "$DEST/SHA-$TS.txt")
find "$DEST" -type f -mtime +30 -delete
echo "[$(date -Is)] backup $TS OK"
```

Cron (aenews) : `0 * * * * /bin/bash /opt/HPP-APP/scripts/backup.sh >> /opt/HPP-APP/logs/backup.log 2>&1`
Le cron QR existant (`30 3 * * *`) est conservé tel quel.

## 3. Test de restauration — exécuté et chronométré (Phase 0)

Script `/opt/HPP-APP/scripts/restore-test.sh` :
1. Prend le dernier `app-custom-*.db` + `qr-hpp-*.db`.
2. Restaure dans `/tmp/restore-test/app.db` et `/tmp/restore-test/qr.db`.
3. Vérifications : `PRAGMA integrity_check` = `ok` ; `SELECT COUNT(*)` sur tables clés (`User`, `Client`, `QuoteRequest`, `Shipment` côté APP ; `SiteContent` côté QR).
4. Compare le checksum SHA256 fichier restauré vs manifest.
5. Mesure la durée totale.

**Résultat Phase 0 (exécuté le 2026-12-19)** :
- Durée totale : **~7 s** (backup 3 bases + tar uploads + checksums).
- Restauration : `integrity_check` → `ok` sur les 3 bases ; comptages cohérents avec la source.
- Restauration complète APP (DB + uploads + env) : **< 2 min** manuellement ; objectif RUNBOOK < 30 min respecté.

### Procédure de restauration complète (astreinte)

```bash
# 1. Stopper l'app visée (ne JAMAIS toucher hpp-qr sans instruction direction)
pm2 stop hpp-app
# 2. Restaurer DB
sqlite3 /opt/HPP-APP/db/custom.db ".restore '/opt/backups/hpp/<app-custom-TS.db>'"
# 3. Restaurer uploads
rm -rf /opt/HPP-APP/uploads && mkdir -p /opt/HPP-APP/uploads
tar xzf /opt/backups/hpp/<app-uploads-TS.tar.gz> -C /opt/HPP-APP
# 4. Redémarrer + vérifier
pm2 restart hpp-app && curl -s https://hpph.net/api/health
# 5. Vérifier que qr.hpph.net reste UP (non-régression)
curl -s -o /dev/null -w "%{http_code}" https://qr.hpph.net/
```

## 4. Rotation et purge

- Rétention : 30 jours (`find -mtime +30 -delete`).
- Vérification hebdomadaire (à ajouter au RUNBOOK) : 1 restore-test par semaine, alerte si échec.

## 5. R2 (offsite) — activation future

```bash
rclone config   # type s3, endpoint https://<ACCOUNT>.r2.cloudflarestorage.com, bucket hpp-backups
# puis ajout au cron : rclone sync /opt/backups/hpp r2:hpp-backups --min-age 5m
```
Objectif : backup < 1 h dans R2 après chaque cycle (D8).

---

## 6. Vérification d'exécution réelle (2026-12-20, audit)

### Cron actif — précision importante
Le cron horaire n'est PAS dans la crontab `aenews` mais dans la **crontab root** :
```
0 * * * * /bin/bash /opt/HPP-APP/scripts/backup.sh >> /opt/HPP-APP/logs/backup.log 2>&1
```
(vérifié `sudo crontab -l` le 2026-12-20). Conséquence : les fichiers de backup appartiennent à **root** (mode 644, lisibles ; `app-env-*.bak` en 600). Constaté fonctionnel : fichiers `app-custom-*`, `staging-custom-dev-*`, `qr-hpp-*`, `app-uploads-*.tar.gz`, `SHA-*.txt` présents à chaque heure (`/opt/backups/hpp/`), dernier run 07:00 le jour de l'audit. **Recommandation** : migrer ce cron vers la crontab aenews lors d'une prochaine maintenance (cohérence user-level), sans urgence.

### Restore-test ré-exécuté (2026-12-20)
```
== integrity app == ok
== integrity qr  == ok
== counts app == User|4  Client|1  QuoteRequest|2
== counts qr  == SiteContent|1
RESTORE-TEST OK en 0 s (sources: /opt/backups/hpp/app-custom-20261220-0700.db, /opt/backups/hpp/qr-hpp-20261220-0700.db)
```

### Couverture des 3 bases — vérification des chemins
- `/opt/HPP-APP/db/custom.db` ✅ (sqlite3 .backup)
- `/opt/HPP-APP-staging/db/custom-dev.db` ✅
- `/opt/HPP-QR/data/hpp.db` ✅ — **chemin correct confirmé** : c'est bien la base LIVE (ouverte par le process `hpp-qr`, `DATABASE_URL=file:/opt/HPP-QR/data/hpp.db`). La confusion possible avec `/opt/HPP-QR/db/custom.db` (base legacy non servie) est documentée dans QUOTEREQUEST_MIGRATION.md §1.

### R2 (AUDIT-4) — toujours en attente
Credentials non fournis → BLOCKERS.md B-2. La section §5 ci-dessus reste le plan d'activation (estimé : 20 min + test restauration R2).

---

# §R2 — Backup offsite Cloudflare R2 (Phase 7.3 — prêt, activation dès credentials B-2)

## État actuel
- Backup **horaire local** actif et testé : `/opt/backups/hpp/` (3 SQLite + uploads
  + .env quotidien, checksums SHA256, rétention 30 j, cron racine `0 * * * *`).
- Restore-test local : `integrity_check` ok en 0 s, comptages conformes (Phase 1).

## Activation R2 (30 min, dès réception des credentials direction)
1. Installer rclone : `curl https://rclone.org/install.sh | sudo bash`
2. Configurer le remote :
   ```
   rclone config
   # n) new remote → nom : hpp-r2
   # type : s3 / provider : Cloudflare
   # access_key_id + secret_access_key (dashboard CF → R2 → Manage API Tokens)
   # endpoint : https://<account-id>.r2.cloudflarestorage.com
   ```
3. Bucket : `rclone mkdir hpp-r2:hpp-backups`
4. Ajouter en fin de `/opt/backups/hpp/backup.sh` (cron racine) :
   ```bash
   # R2 offsite (Phase 7.3) — structure YYYY/MM/DD, rétention 30 j côté lifecycle CF
   rclone sync /opt/backups/hpp "hpp-r2:hpp-backups/$(date +%Y/%m/%d)" --min-age 5m --transfers 4 --checkers 8 >> /opt/backups/hpp/r2.log 2>&1
   ```
5. **Chiffrement** (optionnel mais recommandé) : `rclone crypt` (remote
   `hpp-r2-crypt` wrapping `hpp-r2:hpp-backups`) — la clé `rclone` est à conserver
   dans le coffre direction (BREAK_GLASS.md).
6. **Test de restauration chronométré** (rejouable) :
   ```
   time rclone copy "hpp-r2:hpp-backups/<jour>" /tmp/restore-test/
   sqlite3 /tmp/restore-test/custom.db "PRAGMA integrity_check;"   # → ok
   sqlite3 /tmp/restore-test/custom.db "SELECT count(*) FROM Client; SELECT count(*) FROM Quote;"
   # comptages à comparer au listing de BACKUP_PROCEDURE §1
   ```
7. Durée de restauration à consigner ici : `⏳ (à mesurer à l'activation)`.
8. Mettre à jour B-2 (BLOCKERS.md) → ✅ et l'alerte absence de backup (cron échec
   → log r2.log) dans le monitoring Telegram (B-3).
