# UPTIME_KUMA_SETUP.md — Supervision HPP (audit AUDIT-2 / D10)

> Installé et configuré le 2026-12-20 sur le VPS (95.111.226.63).
> Conteneur Docker `uptime-kuma` (louislam/uptime-kuma:1, v1.23.17), écoute loopback **127.0.0.1:3009** (port hôte 3009 → conteneur 3001).

## 1. Pourquoi 3009 et pas 3001 ?

Le port 3001 du VPS est déjà occupé par un conteneur existant (`siteaenews-frontend`). Uptime Kuma est donc exposé sur **127.0.0.1:3009**, loopback uniquement (non accessible d'Internet).

## 2. Installation (exécutée)

```bash
docker pull louislam/uptime-kuma:1
docker run -d --restart=always --name uptime-kuma \
  -p 127.0.0.1:3009:3001 \
  -v uptime-kuma:/app/data \
  louislam/uptime-kuma:1
```
- `--restart=always` : redémarre avec le daemon Docker.
- Volume `uptime-kuma` : données persistantes (DB kuma.db dans /var/lib/docker/volumes/uptime-kuma/_data/).

## 3. Accès direction

**Option A — tunnel SSH (recommandé tant que le DNS status n'existe pas)** :
```bash
ssh -L 3009:127.0.0.1:3009 aenews@95.111.226.63
# puis ouvrir http://localhost:3009 dans le navigateur
```

**Option B — sous-domaine status.hpph.net (si souhaité)** : nécessite un enregistrement DNS orange-cloud `status.hpph.net` → VPS + bloc nginx avec `auth_basic` (même modèle que staging, PHASE_0_PLAN.md §6). En attente de décision direction (BLOCKERS.md B-4 pour le modèle DNS).

**Identifiants** (à changer à la première connexion) :
- utilisateur : `admin_hpp`
- mot de passe : `HppKuma2026Secure`

## 4. Monitors configurés (exécuté via API socket.io du conteneur)

| # | Nom | URL | Intervalle | Retry | Attendu |
|---|---|---|---|---|---|
| 1 | QR hpph.net (vCard) | https://qr.hpph.net/ | 60 s | 3 × 60 s | HTTP 200-299 |
| 2 | APP hpph.net /api/health | https://hpph.net/api/health | 60 s | 3 × 60 s | HTTP 200-299 |
| 3 | APP hpph.net landing | https://hpph.net/ | 60 s | 3 × 60 s | HTTP 200-299 |
| 4 | APP hpph.net /login | https://hpph.net/login | 300 s | 3 × 60 s | HTTP 200-299 |

Note : l'app QR **scellée** n'expose pas de `/api/health` (404 — décision A-6) ; le monitor 1 surveille sa page d'accueil (200).

**Preuve du 2026-12-20** : les 4 monitors verts — heartbeats DB : `monitor_id 1..4 status=1` (up), pings 210-578 ms via Cloudflare.

## 5. Alertes Telegram

**En attente de credentials** (bot token + chat ID) — voir BLOCKERS.md B-3.
Procédure dès réception : Kuma → Settings → Notifications → Add Notification → type **Telegram** → coller token + chat ID → bouton **Test** → cocher « Active » puis appliquer aux 4 monitors (option « Apply to all existing monitors »).

## 6. Test de coupure (exécuté et validé le 2026-12-20)

| Étape | Heure UTC | Preuve (table heartbeat Kuma) |
|---|---|---|
| `pm2 stop hpp-app` | 06:21:21 | — |
| Détection DOWN | **06:21:24-25** (< 5 s) | monitors 2 et 3 → `status=2` |
| Beats suivants | 06:22:24-25 | monitors 2, 3 toujours DOWN (QR monitor 1 = UP, non affecté) |
| `pm2 start hpp-app` | 06:23:00 | — |
| Récupération UP | **06:23:25** | monitors 1, 2, 3, 4 → `status=1` |
| /api/health | 06:23:30 | `{"status":"ok","db":"up",...}` |

Le dashboard Kuma conserve cet historique de downtime (uptime % par monitor).

⚠️ Le test a été effectué avec le consentement explicite de la direction (instruction audit AUDIT-2).

## 7. Maintenance

```bash
docker ps --filter name=uptime-kuma            # état conteneur
docker logs uptime-kuma --tail 50              # logs
sudo sqlite3 /var/lib/docker/volumes/uptime-kuma/_data/kuma.db \
  "SELECT monitor_id, status, time FROM heartbeat ORDER BY time DESC LIMIT 20;"
docker restart uptime-kuma                     # si besoin (n'affecte pas hpph.net)
```
Le conteneur tourne à côté de hpph.net ; son arrêt n'affecte NI hpph.net NI qr.hpph.net.
