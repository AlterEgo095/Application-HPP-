# HPP — Plateforme logistique (hpph.net)

Application B2B d'**HPP Import & Export** (Kinshasa, RDC) : portail client (suivi de colis,
devis, factures, documents, messagerie) et back-office équipe (CRM, expéditions, conteneurs,
devis/factures, audit, assistant IA, calendrier, campagnes).

> **Deux domaines, deux rôles.** `qr.hpph.net` est la **vitrine marketing** (application séparée,
> hors de ce dépôt). `hpph.net` est **l'application** : la racine `/` est un point d'entrée
> minimaliste (cartes *Espace Client* / *Espace Équipe HPP*) qui mène à `/login`.

## Stack

| Couche | Choix |
| --- | --- |
| Framework | Next.js 16 (App Router, Turbopack, `output: standalone`) · React 19 · TypeScript 5 |
| UI | Tailwind CSS v4 (`@theme inline`) · shadcn/ui · lucide-react · next-themes (dark mode) · sonner |
| Données | Prisma 6 · SQLite (WAL) · FTS5 pour la recherche client |
| Auth | JWT HS256 (cookies httpOnly), TOTP, WebAuthn (passkeys / Face ID), RBAC par rôle |
| IA | NVIDIA NIM (`@/lib/hpp-llm-provider`), assistant avec audit |
| Tests | Vitest (unitaires) · Playwright (e2e) |
| Exploitation | PM2 sur VPS (Node 22), Caddy/Cloudflare devant, sauvegardes SQLite `.backup` |

## Démarrage

```bash
npm install                 # ou bun install
cp .env.example .env        # renseigner DATABASE_URL + HPP_AUTH_SECRET (openssl rand -hex 32)
npx prisma generate
npx prisma db push          # base de développement locale
npm run dev                 # http://localhost:3000
```

Comptes et données de démonstration : voir `docs/` (phases 1 → 8J).

## Scripts

| Commande | Rôle |
| --- | --- |
| `npm run dev` | serveur de développement (port 3000) |
| `npm run build` / `npm start` | build standalone + lancement |
| `HPP_DIST_DIR=.next-prod npx next build` | build de production sans toucher au cache dev |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | vérification de types |
| `npm test` | Vitest (DB de test `db/test-custom.db`, jamais la DB de dev) |
| `npm run test:e2e` | Playwright (serveur dev requis, `storageState` généré par `tests-e2e/global-setup.ts`) |

## Structure

```
src/app/            routes (App Router) — (auth) login/register · (public) legal/contact/services
                    portail/* (client) · gestion/* (équipe) · api/* (≈ 200 routes)
src/components/hpp/ composants métier + design system 8J (tokens navy #1B3A6B / red #E63946)
src/lib/            hpp-*.ts : domaine, RBAC, séquences, documents/PDF, mailer, IA, offline…
prisma/             schema.prisma (44 modèles) + migrations SQL
tests-unit/         Vitest (setup.ts force la DB de test · cleanup.ts purge dans l'ordre des FK)
tests-e2e/          Playwright (baseline 11 specs / 36 scénarios)
scripts/            outillage : mesure de bundle, captures, TOTP de test, déploiement
deploy-vps/         scripts de build/déploiement VPS, migrations SQL, ecosystem.config.cjs
docs/               rapports de phase, décisions, incidents, design system
```

## Design system (phase 8J)

Tokens dans `src/app/globals.css` : spectres **navy** et **red** extraits du logo, neutrals,
sémantiques, ombres d'élévation 1-3, utilitaires `hpp-*` (dégradés, fade, mesh), compat dark
mode pour les classes legacy. Logo : `HPPLogo` (`src/components/hpp/logo.tsx`) — variantes
`mark` / `full` / `monogram`. Mode sombre : `next-themes`, toggle sans FOUC.

## Déploiement (VPS)

1. `bash deploy-vps/build-standalone.sh phase8J-<label>` → tarball standalone + sha256.
2. `python3 deploy-vps/sftp_put.py <tarball> /tmp/<tarball>` (mot de passe via `VPS_PASS`, jamais loggé).
3. Sur le VPS : `EXPECTED_SHA='<sha256>' bash scripts/phase8J-fix-deploy.sh /tmp/<tarball>` —
   pré-vol (health, QR scellé `20232949…16a3f6f3`, disque) → backup T0 (DB + standalone) →
   swap → `pm2 restart --update-env` → smoke 24 points → rollback automatique si gate critique.

## Sécurité

- Aucun secret dans le dépôt (`.env*` ignoré sauf `.env.example`). `NVIDIA_API_KEY`, SMTP et
  VAPID restent dans l'environnement du VPS.
- En-têtes HTTP (CSP, HSTS, Permissions-Policy) dans `next.config.ts` ; RBAC sur toutes les
  routes `/api/portail/*` et `/api/gestion/*` ; rate limiting ; sanitization DOMPurify des
  textes riches ; audit trail.
