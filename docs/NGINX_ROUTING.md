# NGINX_ROUTING.md — Routage hpph.net : 3 server blocks + certificats

> Serveur : vmi3058261 · nginx 1.24 · Cloudflare en amont · UFW : 80/443 via CF uniquement.

## 1. Vue d'ensemble

| Domaine | PM2 | Port | Conf nginx | Certificat |
|---|---|---|---|---|
| `qr.hpph.net` | `hpp-qr` | 3006 | `/etc/nginx/sites-available/qr.hpph.net` — **INCHANGÉ** | LE `qr.hpph.net` (2027-01-14) |
| `hpph.net` | `hpp-app` | 3008 | `/etc/nginx/sites-available/hpph.net` (réécrit) | LE `hpph.net` (réémis 2026-12-19 → 2027-03-19, ancien expiré 2026-10-27) |
| `staging.hpph.net` | `hpp-app-staging` | 3007 | `/etc/nginx/sites-available/staging.hpph.net` (loopback) | aucun (tunnel SSH tant que DNS absent) |

## 2. Contenu `/etc/nginx/sites-available/hpph.net`

```nginx
# HPP Platform (hpph.net) — PM2 hpp-app 127.0.0.1:3008
upstream hpp_app { server 127.0.0.1:3008; keepalive 32; }

server {
    listen 80;
    listen [::]:80;
    server_name hpph.net;

    location /.well-known/acme-challenge/ { root /var/www/certbot; allow all; }
    location / { return 301 https://hpph.net$request_uri; }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name hpph.net;

    ssl_certificate     /etc/letsencrypt/live/hpph.net/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/hpph.net/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;

    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    gzip on; gzip_vary on; gzip_proxied any;
    gzip_types text/plain text/css application/json application/javascript image/svg+xml;

    # Static Next.js (immutable)
    location /_next/static/ {
        proxy_pass http://hpp_app;
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    # Service worker — jamais caché
    location = /sw.js { proxy_pass http://hpp_app; add_header Cache-Control "no-cache"; }

    # API — pas de cache, timeouts longs
    location /api/ {
        proxy_pass http://hpp_app;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }

    location / {
        proxy_pass http://hpp_app;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    client_max_body_size 20M;
    access_log /var/log/nginx/hpph-access.log;
    error_log  /var/log/nginx/hpph-error.log;
}
```

## 3. Contenu `/etc/nginx/sites-available/staging.hpph.net`

```nginx
# Staging HPP — 127.0.0.1:3007 uniquement.
# Tant que staging.hpph.net n'a pas de DNS : accès par tunnel SSH
#   ssh -L 3007:127.0.0.1:3007 aenews@95.111.226.63  → http://localhost:3007
upstream hpp_app_staging { server 127.0.0.1:3007; keepalive 16; }

server {
    listen 80;
    server_name staging.hpph.net;
    # ACME prêt pour l'émission future du certificat dès création du DNS
    location /.well-known/acme-challenge/ { root /var/www/certbot; allow all; }
    location / {
        # Bloqué tant que le DNS/cert n'existent pas (accessibles via tunnel : proxy 3007)
        proxy_pass http://hpp_app_staging;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
> Le bloc 443 staging sera ajouté au moment de l'émission du certificat (`certbot certonly --webroot -w /var/www/certbot -d staging.hpph.net`).

## 4. Isolation (règle §13)

- 3 confs distinctes, 3 upstreams distincts (3006 / 3007 / 3008).
- `hpph.net` ne référence jamais `/opt/HPP-QR` ; `qr.hpph.net` n'est **jamais** relu ni modifié.
- Cookies de session : domaines différents + noms différents → isolation native.

## 5. Certificats — procédure

```bash
# hpph.net (réémission, ancien expiré le 2026-10-27) :
sudo certbot certonly --webroot -w /var/www/certbot -d hpph.net --force-renewal --non-interactive
# staging.hpph.net (future, après création du DNS chez Cloudflare) :
sudo certbot certonly --webroot -w /var/www/certbot -d staging.hpph.net --non-interactive
```
Renouvellement automatique : certbot.timer déjà actif sur le VPS (webroot partagé `/var/www/certbot`).

## 6. Checklist post-activation

- [x] `nginx -t` OK + reload sans erreur
- [x] `https://hpph.net/` → 200 (landing)
- [x] `https://hpph.net/api/health` → 200 JSON complet
- [x] `https://qr.hpph.net/` → 200 **inchangé** (non-régression)
- [x] Redirection 80 → 443 OK sur hpph.net
- [x] Certificat valide jusqu'au 2027-03-19
- [ ] Orange-cloud Cloudflare sur `hpph.net` (action direction — sans elle, accès public impossible avec UFW CF-only)
