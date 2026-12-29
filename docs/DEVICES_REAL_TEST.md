# DEVICES_REAL_TEST.md — 7 tests devices réels (direction, ~1 h)

> Checklist à exécuter sur **iPhone (Safari iOS ≥ 16.4)** et **Android (Chrome ≥ 110)**.
> **Captures vidéo obligatoires** (30–60 s) stockées dans `docs/devices/` —
> nommage : `d{1-7}-{iphone|android}.mp4`. GO final conditionné à ces 7 tests.

## Préparation (2 min)
1. iPhone + Android : ouvrir `https://hpph.net` (si CSS cassé → Ctrl+Shift+R /
   vider le cache Cloudflare — leçon INC-2 : cache `immutable` 1 an).
2. Comptes : portail client démo (`demo.client@hpph.net`) + un staff.
3. Pour d5 (push) : accepter les notifications quand la demande apparaît.

| # | Test | iPhone (Face ID) | Android (empreinte) | Critère de réussite | Vidéo |
|---|---|---|---|---|---|
| d1 | **WebAuthn register** | /portail/profile → Sécurité → « Ajouter Face ID » → suivre la prompt système | idem « empreinte » | credential créé + listé dans « Mes clés » | d1-{dev}.mp4 |
| d2 | **WebAuthn login** | se déconnecter → /login → bouton Face ID visible (email mémorisé) → scanner | idem empreinte | redirection /portail/home < 3 s, aucune saisie mot de passe | d2-{dev}.mp4 |
| d3 | **Push < 5 s** | rester sur /portail/home, staff passe l'expédition test à CUSTOMS depuis /gestion | idem | notification visible ≤ 5 s après la transition, clic → fiche expédition | d3-{dev}.mp4 |
| d4 | **Scanner QR** | /gestion/scan → autoriser caméra → viser un QR d'expédition | idem | fiche expédition ouverte < 1 s après décodage | d4-{dev}.mp4 |
| d5 | **Upload photo message** | /portail/messages → 📎 → Caméra → photo → envoyer | idem (Galerie) | message + miniature visible, staff la voit, download 200 | d5-{dev}.mp4 |
| d6 | **Offline (avion)** | /portail/shipments en cache → mode avion → naviguer → marquer notif lue / envoyer message | idem | contenu servi du cache + badge « en attente de sync » ; au retour online : toast « synchronisées » + données à jour | d6-{dev}.mp4 |
| d7 | **Viewer PDF natif** | /portail/invoices → PDF d'une facture ISSUED (sous-direction demo) → ouverture in-app | idem | PDF lisible dans l'onglet/iframe natif, zoom OK — **confirme/réfute D-P3-7** | d7-{dev}.mp4 |

## Résultats (à remplir par la direction)

| # | iPhone (modèle + iOS) | Android (modèle + version) | Verdict | Lien vidéo |
|---|---|---|---|---|
| d1 | ⏳ | ⏳ | | |
| d2 | ⏳ | ⏳ | | |
| d3 | ⏳ | ⏳ | | |
| d4 | ⏳ | ⏳ | | |
| d5 | ⏳ | ⏳ | | |
| d6 | ⏳ | ⏳ | | |
| d7 | ⏳ | ⏳ | | ⏳ **D-P3-7 à ratifier sur base d7** |

## Si un test échoue
1. Noter le message d'erreur exact + la vidéo → `docs/devices/`.
2. Ouvrir un ticket dans `docs/BLOCKERS.md` (section GO final) — le GO est
   retardé uniquement si le test qui échoue est d1/d2/d3/d4 (coeur fonctionnel).
3. Les éventuels fixes sont déployés via `deploy-vps/build-phase7.sh` avec
   re-contrôle du scellé QR (INC-10 : vérifier chunks 200 post-deploy).

## Contexte technique (pour débugger)
- RP WebAuthn : `hpph.net` (les credentials sont liés au domaine exact).
- VAPID : `VAPID_PUBLIC_KEY` déjà servie par `/api/portail/notifications/vapid-public`.
- Offline : `hpp-sw-v2` (skipWaiting + clients.claim) — en cas de SW bloqué :
  DevTools → Application → Service Workers → Unregister + rechargement.
- Le cache Cloudflare met 1 an sur les chunks : après chaque deploy, forcer le
  rechargement des PWA déjà installées (leçon INC-2).
