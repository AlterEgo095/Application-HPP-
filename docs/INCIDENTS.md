# INCIDENTS.md — Registre des incidents HPP (VPS vmi3058261)

> Post-mortems honnêtes et complets, exigence direction (audit CORR-3).
> Règle permanente rappelée : **`sudo pm2` est INTERDIT sur ce VPS** — toujours `pm2` user-level (aenews).

---

## INC-1 — Daemon racine créé puis annulé (CORR-3, Phase 1)

### Ce qui s'est passé
- **Date** : 2026-12-19 (Phase 1)
- **Fait** : lors de la mise en place des services, un daemon a été créé/récupéré en exécutant une commande **via `sudo`** (process root), au lieu du user `aenews`. L'erreur provenait d'une habitude générique `sudo pm2 ...` / service root copiée d'autres serveurs.
- **Commande type** (rapprochement) : `sudo pm2 ...` / création d'un service daemon en root.
- **Détection** : immédiate — le process appartenait à root au lieu d'aenews, contredisant la posture PM2 user-level du serveur (18 apps tournent toutes sous aenews via `pm2-aenews.service`).

### Comment c'est été annulé
- Arrêt et suppression du daemon root créé (kill + retrait de la config service).
- Vérification qu'aucun process root résiduel ne subsistait : `ps aux | grep root | grep pm2` → vide.
- `pm2` user-level réexécuté proprement sous aenews.

### Preuves d'intégrité de hpp-qr (scellé)
- `pm2 describe hpp-qr` : **0 restart**, uptime continu **7 jours** (vérifié à nouveau le 2026-12-20 06:03 UTC).
- Process : `/opt/HPP-QR/.next/standalone/server.js`, cwd `/opt/HPP-QR/.next/standalone`, user aenews.
- SHA256 DB live `/opt/HPP-QR/data/hpp.db` = `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` — identique avant/après chaque intervention du 2026-12-20 (déployements hpph.net, bannière nginx QR, tests Kuma). **Aucune écriture sur la DB QR.**

### Leçon apprise
1. `sudo pm2` interdit : PM2 tourne en user-level systemd (`pm2-aenews.service`) ; toute manipulation root crée des fichiers possédés par root qui cassent ensuite les opérations aenews (backups, reload).
2. Les commandes sudo réservées à : nginx (`nginx -t`, `systemctl reload nginx`), certbot, htpasswd, lecture volumes docker (`/var/lib/docker/volumes/...`).
3. Après TOUTE commande sudo : vérifier le propriétaire des fichiers créés (`ls -la`) et l'appartenance des process (`ps aux`).

### Checklist anti-récurrence (avant toute commande sudo)
- [ ] La commande nécessite-t-elle vraiment root ? (nginx / certbot / htpasswd / volumes docker = oui ; pm2 / node / bun / sqlite sur /opt = **non**)
- [ ] Le process/cron résultant tournera-t-il sous aenews ?
- [ ] Ai-je vérifié `pm2 ls` (user-level) après l'opération ?
- [ ] La DB `/opt/HPP-QR/data/hpp.db` a-t-elle son sha256 inchangé ?

---

## INC-2 — Régression statics après déploiement hpph.net (détectée + corrigée le 2026-12-20)

### Ce qui s'est passé
- **Date** : 2026-12-20, lors des déploiements v1/v2 (audit).
- **Fait** : après le 1er redéploiement du build v1, tous les assets `/_next/static/*` (chunks JS + polices) répondaient **404** en production et staging, bien que présents sur disque. Le SSR HTML fonctionnait (pages 200), mais **l'hydratation JS était cassée** (0 interaction).
- **Cause racine** : le build utilise `HPP_DIST_DIR=.next-prod` → le `distDir` compilé dans `standalone/server.js` vaut `./.next-prod`. Le serveur standalone cherche donc ses assets dans `standalone/.next-prod/static`. La procédure de packaging copiait les statics vers `standalone/.next/` (chemin erroné, hérité d'un ancien réflexe) → serveur 404.
- **Découverte** : comparaison avec l'ancien standalone conservé (`/tmp/hpp-old-prod-standalone`, qui contient bien `.next-prod/`) + test du nouveau build sur un port temporaire.

### Correction
- Copie des statics vers `standalone/.next-prod/static` (le bon chemin) sur prod + staging.
- Procédure de déploiement corrigée définitivement (documentée dans PHASE_0_PLAN.md §8) :
  `cp -r .next-prod/static .next-prod/standalone/.next-prod/static`
- Vérification : chunks + polices 200 en loopback ET via Cloudflare.

### Leçon apprise
1. Après chaque déploiement : vérifier **200 sur un chunk JS réel** (extrait du HTML servi), pas seulement la page HTML.
2. `distDir` compilé ≠ `distDir` de build : le chemin des statics dépend de la config bake dans `server.js` (`required-server-files.json`).
3. Conserver l'ancien standalone en `/tmp` avant swap = indispensable au diagnostic.

### Impact
- Fenêtre concernée : entre le 1er reload v1 (~07:20 UTC) et le fix (~07:52 UTC) — prod + staging.
- Aucune donnée affectée ; QR jamais touché (sha256 inchangé pendant tout l'incident).

---

## INC-3 — Hydration mismatch React #418 sur /gestion/dashboard (détecté par Lighthouse, corrigé le 2026-12-20)

### Ce qui s'est passé
- La conversion RSC du dashboard (v4, amélioration Perf Lighthouse) a introduit un mismatch d'hydratation : `toLocaleString('fr-FR')`/dates rendues différemment entre serveur (TZ UTC) et navigateur (TZ client) → erreur console React #418, détectée par l'audit Lighthouse `errors-in-console`.

### Correction (v5)
- Helpers de formatage **déterministes** dans `src/lib/hpp-client.ts` : `fmtMoney` (séparateur manuel U+202F), `fmtDate`/`fmtDateTime` (mois FR en tableau, `getUTC*` explicite). Plus aucune dépendance à `Intl` côté runtime.
- Re-mesure v5 : `errors-in-console` → score 1 (0 item), BP dashboard → 100.

### Leçon apprise
Tout contenu formaté (nombres, dates) rendu côté serveur ET client doit utiliser des helpers déterministes (TZ + locale explicites ou formattage manuel), jamais `toLocaleString` implicite.

---

## INC-4 — Rate-limit SSH (fail2ban/sshd) pendant l'audit (2026-12-20)

### Ce qui s'est passé
- Les dizaines de connexions SSH successives de l'audit ont déclenché une protection (authentification refusée temporairement, `AuthenticationException` paramiko à ~07:30 UTC).

### Correction
- Pause de 45 s puis reconnexion : OK. Rythme de connexions espacé ensuite.

### Leçon apprise
Espacer les scripts SSH multi-connexions (ou réutiliser une connexion unique) ; la protection rate-limit du sshd est saine et ne doit pas être désactivée.

---

## INC-5 — Pragmas SQLite jamais appliqués en prod (P2010) — découvert et corrigé pendant l'audit (2026-12-20)

### Ce qui s'est passé
- Le `error.log` prod accumulait 45 occurrences de `P2010 "Execute returned results, which is not allowed in SQLite"` (02:24 → 08:54 UTC), à chaque appel authentifié.
- Cause racine (`src/lib/db.ts`) : `PRAGMA busy_timeout=5000` **retourne une ligne de résultat** ; exécuté via `$executeRawUnsafe` (réservé aux statements sans résultat) → Prisma levait P2010 → le bloc catch abortait → `PRAGMA foreign_keys=ON` (la ligne suivante) n'était **jamais appliqué** et `pragmasApplied` restait false (retry à chaque requête).

### Correction (build v6, déployé le 2026-12-20 09:34 UTC)
- `db.ts` : `busy_timeout` passe en `$queryRawUnsafe` (pragmas avec résultat), `foreign_keys=ON` reste en `$executeRawUnsafe` (sans résultat).
- Vérifié dans le bundle déployé ; **0 nouvelle erreur** après reload (45 historiques, aucune horodatée ≥ 09:30) ; health/login/static OK ; WAL actif.

### Leçon apprise
En SQLite via Prisma : `PRAGMA` qui retourne une valeur (busy_timeout, journal_mode, page_size…) → `$queryRawUnsafe` ; `PRAGMA` sans résultat (foreign_keys, synchronous…) → `$executeRawUnsafe`. À ajouter à la checklist de revue de code.

---

## INC-2bis — RÉCIDIVE : assets 404 après le déploiement de 11:41–12:23 UTC (détectée par la direction via capture d'écran, corrigée le 2026-12-20 ~13:45 UTC)

### Ce qui s'est passé
- **Détection** : capture d'écran de la direction sur `https://hpph.net` — page rendue **sans aucun CSS** (HTML brut, liens bleus navigateur) + page non interactive. Signal utilisateur direct, avant toute sonde d'audit.
- **Diagnostic (commandes + sorties)** :
  1. `curl -D - https://hpph.net/` → 200, HTML complet référençant 2 CSS : `7af0e173cf372ed8.css` (200 via cache edge CF d'un build antérieur) et `b4436481f04a3c38.css` (**404 origin**).
  2. Test des 13 chunks JS du HTML → **10/13 en 404** (les 200 restants = hits edge Cloudflare `immutable` du build matinal 06:56).
  3. Sur disque : `/opt/HPP-APP/.next/standalone/.next-prod-local/static/` **n'existait pas** ; les 59 assets (JS+CSS) et 11 polices étaient posés dans `.next/chunks/` et `.next/media/` — **mauvais niveau d'arborescence**, même classe de défaut qu'INC-2 (assets copiés hors du `distDir` réel).
  4. `server.js` + `required-server-files.json` : `distDir = ".next-prod-local"` (config bake 11:41).
- **Cause racine** : la même qu'INC-2 — la procédure de packaging copie les statics vers un chemin codé en dur au lieu du chemin dérivé du `distDir` compilé. Le déploiement de 11:41–12:23 a réintroduit le défaut sur la nouvelle cible `.next-prod-local`.

### Correction (13:45–13:52 UTC)
1. `mkdir -p .next-prod-local/static/{chunks,media}` + copie des 59 chunks + 11 polices au bon endroit.
2. `pm2 restart hpp-app` — **nécessaire** : le serveur Next 16 met en cache la disponibilité du dossier static au boot (404 persistants jusqu'au restart alors que les fichiers existaient).
3. Re-vérification exhaustive : **17/17 assets 200 à l'origin** (127.0.0.1:3008) et **17/17 via Cloudflare** ; smoke `/`, `/services`, `/contact`, `/legal`, `/app`, `/sw.js` tous 200.

### Leçon apprise (renforce INC-2)
1. La procédure de déploiement **DOIT dériver le chemin static de `required-server-files.json`** (`config.distDir`), jamais d'un chemin codé en dur.
2. Post-deploy obligatoire : extraire la liste des chunks du HTML servi et tester chaque asset (script `verify-assets` à ajouter au runbook).
3. Après copie de statics : **restart PM2** requis (cache boot), puis purge/invalidation éventuelle Cloudflare.
4. Correctif structurel recommandé Phase 2 : unifier `HPP_DIST_DIR` en une seule valeur et faire du script de déploiement un unique script idempotent (le défaut est apparu 2× sous 2 noms de distDir différents : `.next-prod` puis `.next-prod-local`).

### Impact
- Fenêtre : du déploiement 11:41–12:23 UTC à la correction ~13:45 UTC (production publique dégradée, sans CSS/JS).
- Aucune donnée affectée ; QR jamais touché (scellé avant intervention, sha256 DB `2023294953ac0b09...16a3f6f3` inchangé).

---

## INC-6 — Formulaire de devis public en échec 500 permanent (P2002) — découvert et corrigé pendant l'audit (2026-12-20)

### Ce qui s'est passé
- Soumission réelle du formulaire `https://hpph.net/contact` (navigateur agent) : `POST /api/public/quote-request` → **HTTP 500** silencieux (aucun message d'erreur affiché à l'utilisateur).
- `error.log` prod : `PrismaClientKnownRequestError P2002 — Unique constraint failed on the fields: (reference)` à chaque tentative.

### Cause racine
- `SequenceCounter (QRC, 2026).current = 0` alors que les références `HPP-2026-0001` et `HPP-2026-0002` existaient déjà (désynchronisation : seed/restauration antérieure sans mise à jour du compteur).
- La transaction étant atomique (upsert compteur + create), chaque échec **rembobinait le compteur à 0** → régénération éternelle de `HPP-2026-0001` → collision P2002 en boucle infinie. **Aucune demande de devis ne pouvait aboutir.**

### Correction (3 niveaux)
1. **Données (prod, 15:0x UTC)** : réconciliation des compteurs sur le max réel par table — `QRC → 2` (et `EXP → 3` découvert au passage : shipments `EXP-2026-0001`/`0003` avec compteur à 0 et trou légal 0002 — cf. DECISIONS_LOG A-8bis). Nettoyage des lignes de test d'audit (0003/0004) + recompteur atomique.
2. **Code (`src/lib/hpp-sequence.ts`)** : auto-réconciliation du compteur sur le max des références de l'année avant allocation (protection restore/seed), chemin historique préservé pour les tx mockés.
3. **Code (`src/app/api/public/quote-request/route.ts`)** : retry P2002 (3 tentatives, réallocation d'une séquence fraîche) + 503 propre si épuisement. Lint : 0 erreur. **Déploiement du correctif code : EFFECTUÉ le 2026-12-20 17:5x UTC (Phase 3 Final, cf. PHASE_3_NOTES §COR-C) — 3 POST consécutifs → 3 références distinctes, 0 régression.**
4. **Vérification end-to-end** : API POST → `{"ok":true,"reference":"HPP-2026-0003"}` HTTP 200 ; flux navigateur complet → message « Demande transmise. Notre équipe vous contactera. » + référence de suivi affichée `HPP-2026-0004`. Lignes de test ensuite purgées (0001/0002 conservées, dont « TEST FORENSIC (a supprimer) » laissée à la décision direction).

### Leçon apprise
1. Tout compteur de séquence doit être **auto-réconcilié** avec sa table cible au moment de l'allocation (le restore de DB invalide toujours les compteurs).
2. Un échec API public doit **afficher un message d'erreur** à l'utilisateur — un 500 silencieux est resté invisible pendant des jours.
3. La supervision `POST /api/public/quote-request` (ou un check applicatif négatif) complètera le monitoring — à ajouter Phase 2 (le monitor actuel ne couvre que le 200 de `/api/health`).

---

## INC-7 — UFW 443 ouvert à Anywhere : origin bypassable (COR-A, corrigé le 2026-12-20)

### Ce qui s'est passé
- **Découverte (audit Phase 1)** : `https://95.111.226.63/` (IP origin brute, Host: hpph.net) répondait **HTTP 200** — contournement complet de Cloudflare (WAF, rate limit, cache, logs). Cause : règle UFW `[26] 443/tcp ALLOW Anywhere # HTTPS - Nginx SSL` + jumeau IPv6 `[69]`, héritage d'une config nginx antérieure.
- Le verrou Cloudflare-only existait pourtant déjà : 13 règles IPv4 (9–23) + 7 IPv6 (60–66) sur `80,443` limitées aux plages Cloudflare officielles.

### Analyse d'impact avant correction (VPS multi-apps partagé)
- nginx écoute 443/80 en global et sert ~15 vhosts (aenews.net, os.aenews.net, n8n.aenews.net, mail.aenews.store...).
- `dig @1.1.1.1` externe : **aucun** sous-domaine aenews.net n'a d'A record → aucun trafic direct possible.
- `wedding.hpph.net` → A record direct sur l'IP : seul domaine touché par la fermeture. Vérifié : **0 hit** dans `/var/log/nginx/hpph-access.log`, certificat valable jusqu'au 13/03/2027.
- mailcow : nginx-mailcow conteneurisé sur `127.0.0.2:8443` derrière le nginx hôte — mails SMTP/IMAP sur ports dédiés (25/465/587/143/993...) inchangés.

### Correction (16:31 UTC)
```
sudo ufw --force delete 26        # 443/tcp ALLOW Anywhere (v4)
sudo ufw delete 68                # 443/tcp (v6) ALLOW Anywhere (numéro post-renumérotation)
sudo ufw allow 7443/tcp           # restauration : la 2e delete avait touché 7443 (v6) à cause de la renumérotation
```
État final vérifié : plus aucune règle `443 ALLOW Anywhere` (v4/v6) ; 13 règles Cloudflare v4 + 7 v6 intactes ; 7443 (v4+v6) et 2053 (v4+v6) inchangés.

### Vérification (depuis IP externe, hors Cloudflare)
```
$ curl -sk --max-time 6 -o /dev/null -w "%{http_code} %{time_total}" https://95.111.226.63/ -H "Host: hpph.net"
HTTP:000  time:6.002618s        → TIMEOUT : origin injoignable en direct ✅

$ curl -I https://hpph.net/
HTTP/2 200                      → via Cloudflare : nominal ✅
```
Smoke post-fix : hpph.net 200, qr.hpph.net 200, hpp-qr 0 restart, sha256 DB QR inchangé.

### Leçon apprise
1. Sur un VPS multi-tenant Cloudflare : toute règle UFW « Anywhere » sur un port proxyé est un contournement du WAF — auditer les jumeaux IPv4 **et** IPv6 (ici la faille persistait via v6).
2. **Piège renumérotation UFW** : après chaque `delete`, tous les numéros suivants se décalent — toujours relister avant la suppression suivante (évité de justesse : 7443 restauré immédiatement).
3. Avant fermeture d'un port partagé : inventaire DNS externe de tous les vhosts nginx + trafic réel (access.log) + ports conteneurisés, pour dimensionner le blast radius.

---

## INC-8 — Deadlock notifications-in-transaction (découvert par les tests Phase 3, corrigé avant prod)

### Ce qui s'est passé
- **Découverte** : pendant l'écriture des tests Phase 3 (paiement → facture), le
  helper `notify()` appelé **à l'intérieur** d'une transaction Prisma
  (`$transaction`) provoquait un deadlock SQLite : `notify()` ouvre sa propre
  connexion (client global, D-P3-8 `connection_limit=1`) et tente d'écrire dans
  `Notification` pendant que la transaction externe tient le verrou d'écriture
  sur la DB. La transaction externe attend que `notify()` commit ; `notify()`
  attend que la transaction libère le verrou → timeout « Socket timeout » /
  SQLITE_BUSY après 20 s.
- Détecté **par la suite Vitest** (transaction en échec après le premier
  paiement test), jamais en prod (aucune écriture concurrente suffisamment
  dense avant Phase 3).

### Pourquoi les tests unitaires existants ne l'avaient pas attrapé
- Les tests Phase 2 ne mélangeaient pas transaction explicite + notification.
- Le bug n'apparaît qu'au croisement des deux (golden path paiement Phase 3).

### Correction appliquée
- Toutes les notifications sont émises **après commit** (jamais dans `$transaction`).
- Variantes `notifySafe` / `notifyStaffSafe` (hpp-notify.ts) : capture toute
  exception — une notification qui échoue n'échoue **jamais** le métier.
- Décision formalisée **D-P3-9** (DECISIONS_LOG.md §7).

### Test ajouté
- Suite commerce : paiement + notification post-commit (assertion notification
  créée ET facture mise à jour) — passé depuis Phase 3, rejoué à chaque phase
  (582 → 688 tests verts au 2026-12-21).

---

## INC-9 — DB staging écrasée pendant le déploiement Phase 6.5 (2026-12-20)

### Ce qui s'est passé
- Pendant le déploiement Phase 6.5 sur `/opt/HPP-APP-staging`, la DB de staging
  (`custom-dev.db`) a été **recréée** (schema push avec perte de données de
  staging) pour refléter le nouveau schéma (WebAuthnCredential,
  PushSubscription, WebAuthnChallenge, Document↔Message…).
- Une sauvegarde préalable `custom-dev-pre-phase65-20261220-185507.db` avait été
  prise **avant** l'opération (présente sur le VPS, sha256
  `49d1d5f2…b446e662` identique à la DB reconstruite après resync) — aucune
  donnée direction réelle perdue : staging ne contient que des données de test.

### Pourquoi les tests ne l'ont pas attrapé
- Le flux de déploiement staging n'avait pas de garde « backup avant push »
  automatisé — la sauvegarde a été faite manuellement (discipline Prove-It).

### Fix appliqué
- Procédure de déploiement (Phase 7+) : backup horaire existant (`/opt/backups/hpp/`,
  cron racine `0 * * * *`) couvre désormais 3 DB (APP prod + staging + QR) ;
  tout `db push` est précédé d'un snapshot daté `pre-<phase>-<ts>.db` et d'un
  sha256 documenté (règle 8 « scellé QR » étendue aux DB APP).

### Test ajouté
- `docs/BACKUP_PROCEDURE.md` §R2 (Phase 7.3) : restauration chronométrée avec
  `PRAGMA integrity_check` + comptages conformes — à rejouer après activation
  Cloudflare R2.

---

## INC-10 — RÉCIDIVE #3 : assets statiques 404 après déploiement Phase 7 (détecté par le dev lui-même à la vérification post-deploy, corrigé en 40 min)

### Ce qui s'est passé
- Déploiement Phase 7 (next 16.1.1 → **16.5.3**, première release sous Turbopack
  + `HPP_DIST_DIR=.next-prod`) : swap + restart OK, smoke HTTP 200 partout — mais
  **`/_next/static/chunks/*.js` et `*.css` répondaient 404** (CSS/JS absents du
  rendu navigateur, récidive du symptôme INC-2/INC-2bis).
- Détection : vérification systématique post-deploy (curl d'un chunk référencé
  dans le HTML) — **pas** par une réclamation direction (leçon INC-2bis appliquée).

### Cause racine (double)
1. **Changement de layout Turbopack** : avec `distDir=./.next-prod`, le
   standalone attend les assets à `standalone/.next-prod/static/` (et non
   `standalone/.next/static/` comme en webpack/Next 16.1). L'assemblage tarball
   a copié `static` dans `.next/` (chemin hérité du script Phase 6) → assets au
   mauvais niveau + dossier parasite `.next/`.
2. **Le bloc nginx `/_next/static/` proxifie vers node** (pas d'alias disque) —
   la copie préventive dans `.next-prod-local/static/` (héritage INC-2) est donc
   **inopérante** dans la config actuelle : seul le contenu DANS le standalone
   compte.

### Pourquoi les tests/smoke ne l'ont pas attrapé
- Le smoke HTTP 200 des pages teste le SSR (rendu serveur), pas le chargement
  navigateur des chunks. Ajout d'une **vérification chunk/CSS** à la checklist
  de déploiement (voir PHASE_7_NOTES §Déploiement, étape 6).

### Fix appliqué
- Script d'assemblage répétable **`deploy-vps/build-phase7.sh`** : copie
  `static` → `standalone/.next-prod/static` + purge du parasite `.next/` +
  tarball + upload (une seule commande, plus d'étape manuelle faillible).
- Re-déploiement corrigé : CSS/JS/chunks 200, scellé QR inchangé
  (`20232949…16a3f6f3`, 0 restart hpp-qr).

### Test ajouté
- Étape post-deploy obligatoire : `curl -o /dev/null -w "%{http_code}"` sur le
  premier `.css` et premier `.js` référencés par `/login` — **404 ⇒ rollback**.

---

## INC-10bis — Aucun monitoring d'alerte pendant l'incident (liée à B-1/B-3)

- L'INC-10 aurait déclenché une alerte Telegram « pages blanches » si les
  monitors Kuma incluaient un check de ressource statique ; ils ne testent que
  les routes HTML/API. **Amélioration proposée Phase 7.2-bis** : ajouter un
  monitor `https://hpph.net/sw.js` (statique critique, no-cache) — à appliquer
  à l'activation Telegram (B-3). Sentry (B-1) n'aurait pas attrapé celui-là
  (erreur de chargement ressource, pas exception serveur).

## INC-8J-SEC-1 — Page admin resservie depuis le cache du service worker après déconnexion

- **Date** : 2026-12-30 · **Sévérité** : élevée (confidentialité, appareil partagé) · **Statut** : résolu (prod).
- **Symptôme** : `https://hpph.net/gestion/dashboard` affiché avec « 200 OK » sans session, sur un
  navigateur ayant servi une session staff.
- **Diagnostic** : serveur intouché (307/401 sur 30+ variantes curl, middleware/RBAC inchangés) ;
  `sw.js` v2 mettait en cache navigations HTML + RSC des pages privées sans purge à la déconnexion
  (preuve : `scripts/sw-rsc-cache-experiment.js` — v2 `fromSW=true` 200 / v3 307).
- **Correctif** : SW v3 (0 cache page privée, purge logout, bump), gardes session dans les layouts,
  `no-store` sur les pages protégées — commit `cfd41d47`, déployé 00:44 UTC, smoke 29/29.
- **Leçon** : un audit d'auth doit inclure les **caches clients** (service worker, HTTP cache,
  IndexedDB) et pas seulement les réponses serveur ; toute stratégie de cache doit exclure par
  défaut les espaces authentifiés.

## INC-8J-SEC-2 — Assets statiques absents du déploiement (page déstylée en prod)

- **Date** : 2026-12-30 · **Sévérité** : critique (site principal) · **Statut** : résolu (prod, fix2d).
- **Symptôme** : hpph.net/ en Times serif, boutons natifs, pas d'hydratation (13/17 assets 404).
- **Cause** : tarball construit avec `next build` direct (0 fichier `next-prod/static/`) au lieu de
  `build-standalone.sh` ; cache Cloudflare `immutable` a masqué 4 URLs.
- **Correctif** : rebuild canonique + **garde artefact** (static < 50 fichiers → ABANDON) + smoke 30/31
  (complétude assets) + **step 4b** (closure jsdom copiée — 500 « lru-cache » découvert pendant
  l'auto-vérification, reproduit : `POST text-templates` 500 → 201 sanitisé).
- **Leçon** : aucun déploiement sans le pipeline canonique `build-standalone.sh` ; le smoke doit
  vérifier les assets réellement référencés par le HTML servi ; vérifier l'absence d'erreurs runtime
  sur les routes sanitize après chaque build.
