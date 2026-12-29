# PHASE_0_PLAN.md — Plan infra détaillé (hpph.net + staging.hpph.net)

> Exécuté le 2026-12-19 sur vmi3058261 (95.111.226.63, Ubuntu 24.04, Node v20.20.2, nginx 1.24, PM2 systemd `pm2-aenews`, certbot 2.9.0).

## 1. État relevé (pré-Phase 0)

| Élément | État relevé |
|---|---|
| `qr.hpph.net` | PM2 `hpp-qr` online (6 j), `/opt/HPP-QR`, port 3006, DB live `/opt/HPP-QR/data/hpp.db` — **SCELLÉ** |
| `hpph.net` DNS | A → 95.111.226.63 (résout OK) |
| nginx `hpph.net` | bloc présent dans `sites-available` mais **non activé**, upstream mort `127.0.0.1:3090` |
| Cert LE `hpph.net` | **EXPIRÉ** le 2026-10-27 → réémission obligatoire |
| `staging.hpph.net` DNS | **absent** → fallback tunnel SSH (décision A-2) |
| Ports 3007 / 3008 | libres |
| Uptime Kuma / Sentry / rclone / ClamAV | absents (voir DECISIONS_LOG A-3/4/5, D12) |
| Cron QR existant | `30 3 * * * /opt/HPP-QR/scripts/backup.sh` (ne pas toucher) |

## 2. Arborescence cible

```
/opt/HPP-APP/               # PROD hpph.net (PM2 hpp-app, 3008)
├── .next/standalone/       # build Next standalone
├── db/custom.db            # base SQLite PROD (WAL)
├── uploads/                # documents (uuid, path structuré)
├── logs/                   # out.log / error.log PM2
├── scripts/                # backup.sh, restore-test.sh
├── ecosystem.config.cjs
└── docs/                   # documents Phase 0 + plateforme

/opt/HPP-APP-staging/       # STAGING (PM2 hpp-app-staging, 3007, 127.0.0.1)
├── .next/standalone/
├── db/custom-dev.db
├── uploads/  logs/  ecosystem.config.cjs

/opt/backups/hpp/           # backups horaires 2 apps (rétention 30 j)
```

## 3. Commandes exécutées (chronologie)

### 3.1 Dossiers + permissions
```bash
sudo mkdir -p /opt/HPP-APP/{db,uploads,logs,scripts,docs} /opt/HPP-APP-staging/{db,uploads,logs} /opt/backups/hpp
sudo chown -R aenews:aenews /opt/HPP-APP /opt/HPP-APP-staging /opt/backups/hpp
```

### 3.2 Clés VAPID (D18, pré-générées Phase 0)
```bash
npx web-push generate-vapid-keys   # → clés stockées dans /opt/HPP-APP/.env (600)
```

### 3.3 D23 — export one-shot QuoteRequest (lecture seule QR)
```bash
sqlite3 "file:/opt/HPP-QR/db/custom.db?mode=ro" ".mode json" \
  ".output /opt/HPP-APP/docs/quoterequest_export.json" \
  "SELECT * FROM QuoteRequest ORDER BY id;"
# puis import dans la base hpph.net avec source='QR_MIGRATION' (script seed)
```

### 3.4 nginx — 3 server blocks (voir NGINX_ROUTING.md pour le contenu complet)
```bash
# 1) Bloc HTTP hpph.net (ACME + redirect) → activer, reload
sudo ln -sf /etc/nginx/sites-available/hpph.net /etc/nginx/sites-enabled/hpph.net
sudo nginx -t && sudo systemctl reload nginx
# 2) Réémission certificat (ancien expiré 2026-10-27)
sudo certbot certonly --webroot -w /var/www/certbot -d hpph.net --force-renewal --non-interactive
# 3) Bloc HTTPS hpph.net (3008) + bloc staging (3007, loopback)
sudo nginx -t && sudo systemctl reload nginx
```

### 3.5 PM2
```bash
pm2 start /opt/HPP-APP-staging/ecosystem.config.cjs --only hpp-app-staging
pm2 start /opt/HPP-APP/ecosystem.config.cjs --only hpp-app
pm2 save   # persistance pm2-aenews.service
```

### 3.6 Cron backup horaire (2 apps)
```bash
# crontab aenews — en PLUS du cron QR existant (30 3 * * *), sans le modifier
0 * * * * /bin/bash /opt/HPP-APP/scripts/backup.sh >> /opt/HPP-APP/logs/backup.log 2>&1
```
`backup.sh` : `sqlite3 .backup` de `custom.db` (+ staging `custom-dev.db`) **et** copie read-only de `/opt/HPP-QR/data/hpp.db`, tar des `uploads/`, rétention 30 j, checksum SHA256.

### 3.7 Test de restauration (chronométré)
```bash
/opt/HPP-APP/scripts/restore-test.sh   # restaure le dernier backup dans /tmp/restore-test + requêtes de vérification
```

## 4. Health endpoint (contrat)

`GET https://hpph.net/api/health` → 200 :
```json
{ "status": "ok", "db": "up", "uploads": "writable", "diskFreeGB": 35.8,
  "version": "1.0.0", "commit": "phase1" }
```
- `db: up/down` = SELECT 1 sur Prisma
- `uploads` = test d'écriture `uploads/.healthcheck`
- `diskFreeGB` = statvfs
- Toute valeur dégradée → 503.

## 5. Monitoring (état + plan)

| Composant | État Phase 0 | Plan |
|---|---|---|
| `/api/health` hpph.net | implémenté | consommé par Kuma/monitor externe |
| Uptime Kuma | non déployé | `docker run -d --restart=always -p 127.0.0.1:3001:3001 louislam/uptime-kuma` + 2 monitors : `https://hpph.net/api/health` (60 s, alerte Telegram après 3 échecs) et `https://qr.hpph.net/` |
| Sentry | non configuré | 2 projets (hpp-app, hpp-qr) dès DSN fournis |
| Logs | pino JSON → PM2 + logrotate quotidien (pm2-logrotate déjà actif) | — |
| X-Request-Id | middleware implémenté (génération + echo header) | — |

## 5bis. Cloudflare orange-cloud sur hpph.net — ACTIVÉ ET VÉRIFIÉ

> ~~Bloquant pour l'accès public~~ → **RÉSOLU**. La direction a activé l'orange-cloud (le 2026-12-19/20) ; accès public vérifié le **2026-12-20** :

| Test | Commande | Résultat |
|---|---|---|
| Depuis IP externe | `curl -sI https://hpph.net` | **HTTP/2 200**, `server: cloudflare`, `cf-ray: …HKG` |
| Depuis le VPS | `curl -sI https://hpph.net` | **HTTP/2 200**, `cf-ray: …FRA` (2 PoP différents = routage public réel) |
| `/api/health` externe | `curl -s https://hpph.net/api/health` | JSON complet 200 : `{"status":"ok","db":"up","uploads":"writable",...}` |
| `/login`, `/app` | GET | 200 |
| `/portail/home`, `/gestion/dashboard` | GET | **307 → /login** (garde middleware, comportement attendu) |
| Boucle de redirection | `curl -sIL -o /dev/null -w "%{url_effective} final=%{http_code} redirects=%{num_redirects}"` | `final=200 redirects=0` — **aucune boucle** |
| `qr.hpph.net` | GET | 200 via Cloudflare (cf-ray présent) |
| Mixed content | audit Lighthouse `best-practices` | 100 (aucune erreur console après fix INC-2) |

Headers Cloudflare visibles : `server: cloudflare`, `cf-ray`, `cf-cache-status`, `report-to` (cf-nel).

## 6. Checklist GO/NO-GO Phase 0

- [x] D23 exécutée + doc + export JSON archivé (`docs/quoterequest_export.json`)
- [x] Landing planifiée (créée en Phase 1)
- [x] Staging opérationnel (fallback tunnel SSH, DNS à ajouter par la direction)
- [x] nginx 3 blocks + certificat LE `hpph.net` réémis (2026-12-19 → 2027-03-19)
- [x] Backup horaire 2 apps + rétention 30 j + restauration **testée et chronométrée**
- [x] `/api/health` conforme (db, uploads, disk, version, commit)
- [x] Clés VAPID générées → `.env`
- [x] `X-Request-Id` + logs pino
- [x] Docs : RBAC_MATRIX, BACKUP_PROCEDURE, BREAK_GLASS, DECISIONS_LOG, QUOTEREQUEST_MIGRATION, NGINX_ROUTING
- [x] Test non-régression QR : health HTTP 200 sur `qr.hpph.net/` avant/après (aucun changement côté QR : zéro fichier touché)
- [x] Exécution : PM2 `hpp-app` (3008) + `hpp-app-staging` (3007) online, health 200, landing 200, login staff OK, backup + restore-test OK, QR non-régressé (200, sha DB inchangé)
- [ ] Kuma + Sentry + R2 : en attente direction (documentés)
- [ ] **Orange-cloud Cloudflare hpph.net** : ACTION DIRECTION (voir §5bis)

## 9. CORR-2 — staging.hpph.net : préparation auth_basic (en attente DNS)

Tout est prêt côté serveur ; il ne manque que l'enregistrement DNS (BLOCKERS.md B-4) :
```bash
# dès que staging.hpph.net résout :
sudo certbot certonly --webroot -w /var/www/certbot -d staging.hpph.net --non-interactive
sudo htpasswd -c /etc/nginx/.htpasswd-staging hpp-dir
# bloc 443 à ajouter à /etc/nginx/sites-available/staging.hpph.net :
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name staging.hpph.net;
    ssl_certificate /etc/letsencrypt/live/staging.hpph.net/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/staging.hpph.net/privkey.pem;
    auth_basic "HPP Staging";
    auth_basic_user_file /etc/nginx/.htpasswd-staging;
    location / {
        proxy_pass http://hpp_app_staging;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 20M;
    }
}
sudo nginx -t && sudo systemctl reload nginx
```
Le bloc 80 existant (ACME + proxy) reste inchangé. Alternatives acceptées : Basic Auth (recommandé) ou whitelist IP direction (`allow <ip>; deny all;`).

## 10. AUDIT-9a — Protocole de test devices réels (à exécuter par la direction)

**iPhone (iOS ≥ 16, Safari)** — 15 min :
1. Ouvrir `https://hpph.net/app` dans Safari.
2. Bouton « Partager » → « Sur l'écran d'accueil » → **Ajouter** (photo).
3. Ouvrir l'icône HPP depuis l'écran d'accueil → vérifier **pas de barre d'URL** (mode standalone) + splash/écran d'accueil (photo).
4. Se connecter avec un compte CLIENT de test → dashboard portail.
5. Noter le modèle exact + version iOS (Réglages → Général → Informations).

**Android (Chrome ≥ 110)** — 15 min :
1. Ouvrir `https://hpph.net/app` dans Chrome.
2. Menu ⋮ → « Installer l'application » **ou** bannière `beforeinstallprompt` proposée par /app (photo du prompt natif).
3. Ouvrir depuis le lanceur → vérifier mode standalone (pas de barre d'URL) + splash (photo).
4. Login CLIENT de test → dashboard.
5. Noter le modèle + version Android.

Envoyer les captures + modèles à l'équipe dev pour complément de `LIGHTHOUSE_REPORT.md §4` et lever BLOCKERS.md B-5.

## 11. Procédure de déploiement CORRIGÉE (INC-2 — à suivre strictement)

```bash
# 1. Build vers le dist dir séparé (ne touche pas le dev server local)
HPP_DIST_DIR=.next-prod bunx next build

# 2. Packaging — ⚠️ les statics vont dans .next-prod/standalone/.next-prod/static
#    (le distDir compilé dans server.js vaut "./.next-prod" — INC-2)
mkdir -p .next-prod/standalone/.next-prod
cp -r .next-prod/static .next-prod/standalone/.next-prod/static
rm -rf .next-prod/standalone/public && cp -r public .next-prod/standalone/public
tar czf /tmp/hpp-standalone.tar.gz -C .next-prod standalone

# 3. Upload SFTP → VPS puis swap + reload (staging d'abord, prod ensuite)
#    LAYOUT VPS ATTENDU : /opt/HPP-APP/.next/standalone/.next-prod/{static,server,...}

# 4. Vérifications OBLIGATOIRES après chaque reload :
curl -s http://127.0.0.1:3008/api/health
C1=$(curl -s http://127.0.0.1:3008/ | grep -oE '/_next/static/chunks/[^"]+\.js' | head -1)
curl -s -o /dev/null -w "chunk %{http_code}\n" "http://127.0.0.1:3008$C1"   # doit être 200
sha256sum /opt/HPP-QR/data/hpp.db   # = 2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3
```
L'ancien standalone est conservé dans /tmp avant chaque swap (rollback instantané : `mv` inverse + `pm2 reload`).
