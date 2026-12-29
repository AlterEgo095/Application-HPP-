/**
 * Phase 8G-2 (restauration) — Recherche globale ⌘K.
 *
 * Recherche multi-catégories côté serveur, scannée par rôle (RBAC §7.3) :
 * - ADMIN       : clients · devis · factures · colis · conteneurs · groupages · notes (+ audit)
 * - COMMERCIAL  : clients · devis · factures · colis · notes — portefeuille ASSIGNÉ
 *                 uniquement (même prédicat que /api/gestion/my-clients : assignedToUserId = userId)
 * - OPERATIONS  : colis · conteneurs · groupages
 *
 * Clients : table virtuelle FTS5 `clients_fts` (colonnes client_id UNINDEXED, name,
 * email, phone, company — maintenue par triggers AFTER INSERT/UPDATE/DELETE sur
 * "Client") + repli LIKE systématique (couvre les cas limites du tokenizer FTS).
 * INVARIANT INC-8B-0 : aucune écriture sur clients_fts ici — lecture MATCH seule.
 *
 * Résilience : chaque catégorie est encapsulée dans sa promesse avec
 * .catch(() => []) — l'échec d'une catégorie ne casse jamais les autres.
 */

import { db } from '@/lib/db'

/** Longueur max de la requête après assainissement (~64 chars). */
const MAX_QUERY_LENGTH = 64

export interface SearchResultItem {
  id: string
  label: string
  href: string
  meta?: string
}

export interface SearchResultGroup {
  category: string
  items: SearchResultItem[]
}

export interface AuditSearchItem {
  id: string
  action: string
  entity: string
  createdAt: string
  actorId: string | null
}

export interface GlobalSearchResult {
  groups: SearchResultGroup[]
  audit?: AuditSearchItem[]
}

/** Matrice RBAC de la recherche : catégories autorisées par rôle (§7.3). */
export const CATEGORY_BY_ROLE: Record<string, string[]> = {
  ADMIN: ['clients', 'quotes', 'invoices', 'shipments', 'containers', 'groups', 'notes'],
  COMMERCIAL: ['clients', 'quotes', 'invoices', 'shipments', 'notes'],
  OPERATIONS: ['shipments', 'containers', 'groups'],
}

/** Ordre canonique d'affichage des groupes dans la palette. */
const CATEGORY_ORDER = ['clients', 'quotes', 'invoices', 'shipments', 'containers', 'groups', 'notes']

/**
 * Neutralise la syntaxe FTS5 (opérateurs `" * : ( )` et mots-clés
 * NEAR/NOT/AND/OR) — ne conserve que lettres/chiffres/espaces, trim,
 * max 64 chars. Retourne '' si plus rien (valeur sûre pour MATCH).
 */
export function sanitizeFtsQuery(q: string): string {
  return q
    .replace(/["*():^]/g, ' ')
    .replace(/\b(NEAR|NOT|AND|OR)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .slice(0, MAX_QUERY_LENGTH)
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Assainit la requête pour un LIKE SQLite : `% _ \` remplacés par espace
 * (jokers neutralisés → jamais de pattern injecté), trim, espaces compressés,
 * max 64 chars.
 */
export function sanitizeLikeQuery(q: string): string {
  return q
    .replace(/[%_\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_QUERY_LENGTH)
    .trim()
}

interface ClientRow {
  id: string
  name: string
  company: string | null
}

interface NumberRow {
  id: string
  number: string
  reference: string // groupages ContainerGroup (GR-P : pas de champ number)
}

interface ShipmentRow {
  id: string
  number: string
  trackingId: string
}

interface NoteRow {
  id: string
  content: string
  clientId: string
}

interface AuditRow {
  id: string
  action: string
  entity: string
  createdAt: Date
  actorId: string | null
}

/**
 * Recherche globale multi-catégories. `role` inconnu → aucune catégorie.
 * `opts.audit === true` → ajoute les dernières entrées d'audit correspondantes
 * (rôle ADMIN uniquement — le rôle est revérifié ici même si la route filtre).
 */
export async function globalSearch(
  q: string,
  role: string,
  userId: string,
  opts?: { audit?: boolean },
): Promise<GlobalSearchResult> {
  const fts = sanitizeFtsQuery(q)
  const like = sanitizeLikeQuery(q)
  if (!fts && !like) return { groups: [] }

  const categories = CATEGORY_BY_ROLE[role] ?? []
  if (categories.length === 0) return { groups: [] }

  const has = (c: string) => categories.includes(c)
  const likePattern = `%${like}%`

  // Portefeuille COMMERCIAL : clients ASSIGNÉS uniquement (prédicat my-clients).
  const isCommercial = role === 'COMMERCIAL'
  const scopeSql = isCommercial ? 'AND c."assignedToUserId" = ?' : ''
  const withScope = (base: unknown[]): unknown[] => (isCommercial ? [...base, userId] : base)

  // Expression MATCH FTS5 : chaque token en recherche préfixée ("kin" → kin*).
  // Construite depuis la requête assainie (lettres/chiffres/espaces) — sûre.
  const ftsMatch = fts ? fts.split(/\s+/).map((t) => `${t}*`).join(' ') : ''

  const jobs: Array<Promise<SearchResultGroup | null>> = []

  // --- Clients : FTS5 (path principal) + repli LIKE (edge cases tokenizer) ---
  if (has('clients')) {
    jobs.push(
      (async (): Promise<SearchResultGroup> => {
        const items: SearchResultItem[] = []
        const seen = new Set<string>()
        if (ftsMatch) {
          try {
            const rows = await db.$queryRawUnsafe<ClientRow[]>(
              `SELECT c."id", c."name", c."company"
               FROM clients_fts f
               JOIN "Client" c ON c."id" = f."client_id"
               WHERE clients_fts MATCH ?
                 AND c."archivedAt" IS NULL
                 ${scopeSql}
               LIMIT 5`,
              ...withScope([ftsMatch]),
            )
            for (const r of rows) {
              seen.add(r.id)
              items.push({ id: r.id, label: r.name, href: `/gestion/clients/${r.id}`, meta: r.company ?? undefined })
            }
          } catch {
            // clients_fts indisponible/corrompu → le repli LIKE ci-dessous suffit.
          }
        }
        if (like && items.length < 5) {
          const rows = await db.$queryRawUnsafe<ClientRow[]>(
            `SELECT c."id", c."name", c."company"
             FROM "Client" c
             WHERE c."archivedAt" IS NULL
               AND (c."name" LIKE ? OR c."email" LIKE ? OR c."phone" LIKE ? OR c."company" LIKE ?)
               ${scopeSql}
             LIMIT 5`,
            ...withScope([likePattern, likePattern, likePattern, likePattern]),
          )
          for (const r of rows) {
            if (seen.has(r.id)) continue
            items.push({ id: r.id, label: r.name, href: `/gestion/clients/${r.id}`, meta: r.company ?? undefined })
          }
        }
        return { category: 'clients', items: items.slice(0, 5) }
      })().catch(() => null),
    )
  }

  // --- Devis (numéro) ---
  if (has('quotes') && like) {
    jobs.push(
      db
        .$queryRawUnsafe<NumberRow[]>(
          `SELECT q."id", q."number"
           FROM "Quote" q
           JOIN "Client" c ON c."id" = q."clientId"
           WHERE q."number" LIKE ? AND c."archivedAt" IS NULL
             ${scopeSql}
           ORDER BY q."createdAt" DESC
           LIMIT 5`,
          ...withScope([likePattern]),
        )
        .then((rows) => ({
          category: 'quotes',
          items: rows.map((r) => ({ id: r.id, label: r.number, href: `/gestion/quotes/${r.id}` })),
        }))
        .catch(() => null),
    )
  }

  // --- Factures (numéro — jamais null : numéro posé à l'émission ISSUED) ---
  if (has('invoices') && like) {
    jobs.push(
      db
        .$queryRawUnsafe<NumberRow[]>(
          `SELECT i."id", i."number"
           FROM "Invoice" i
           JOIN "Client" c ON c."id" = i."clientId"
           WHERE i."number" IS NOT NULL AND i."number" LIKE ? AND c."archivedAt" IS NULL
             ${scopeSql}
           ORDER BY i."createdAt" DESC
           LIMIT 5`,
          ...withScope([likePattern]),
        )
        .then((rows) => ({
          category: 'invoices',
          items: rows.map((r) => ({ id: r.id, label: r.number, href: `/gestion/invoices/${r.id}` })),
        }))
        .catch(() => null),
    )
  }

  // --- Colis (numéro OU trackingId) ---
  if (has('shipments') && like) {
    jobs.push(
      db
        .$queryRawUnsafe<ShipmentRow[]>(
          `SELECT s."id", s."number", s."trackingId"
           FROM "Shipment" s
           JOIN "Client" c ON c."id" = s."clientId"
           WHERE (s."number" LIKE ? OR s."trackingId" LIKE ?) AND c."archivedAt" IS NULL
             ${scopeSql}
           ORDER BY s."createdAt" DESC
           LIMIT 5`,
          ...withScope([likePattern, likePattern]),
        )
        .then((rows) => ({
          category: 'shipments',
          items: rows.map((r) => ({
            id: r.id,
            label: r.number,
            href: `/gestion/shipments/${r.id}`,
            meta: r.trackingId,
          })),
        }))
        .catch(() => null),
    )
  }

  // --- Conteneurs (numéro ISO — pas de fiche détail : liste + filtre q) ---
  if (has('containers') && like) {
    jobs.push(
      db
        .$queryRawUnsafe<NumberRow[]>(
          `SELECT ct."id", ct."number"
           FROM "Container" ct
           WHERE ct."number" LIKE ?
           ORDER BY ct."createdAt" DESC
           LIMIT 5`,
          likePattern,
        )
        .then((rows) => ({
          category: 'containers',
          items: rows.map((r) => ({
            id: r.id,
            label: r.number,
            href: `/gestion/containers?q=${encodeURIComponent(r.number)}`,
          })),
        }))
        .catch(() => null),
    )
  }

  // --- Groupages (référence GRP — liste conteneurs filtrée) ---
  if (has('groups') && like) {
    jobs.push(
      db
        .$queryRawUnsafe<NumberRow[]>(
          `SELECT g."id", g."reference"
           FROM "ContainerGroup" g
           WHERE g."reference" LIKE ? AND g."archivedAt" IS NULL
           ORDER BY g."createdAt" DESC
           LIMIT 5`,
          likePattern,
        )
        .then((rows) => ({
          category: 'groups',
          items: rows.map((r) => ({
            id: r.id,
            label: r.reference,
            href: `/gestion/containers?q=${encodeURIComponent(r.reference)}`,
          })),
        }))
        .catch(() => null),
    )
  }

  // --- Notes CRM (contenu, non archivées — extrait 60 chars) ---
  if (has('notes') && like) {
    jobs.push(
      db
        .$queryRawUnsafe<NoteRow[]>(
          `SELECT n."id", n."content", n."clientId"
           FROM "ClientNote" n
           JOIN "Client" c ON c."id" = n."clientId"
           WHERE n."archivedAt" IS NULL AND n."content" LIKE ? AND c."archivedAt" IS NULL
             ${scopeSql}
           ORDER BY n."createdAt" DESC
           LIMIT 5`,
          ...withScope([likePattern]),
        )
        .then((rows) => ({
          category: 'notes',
          items: rows.map((r) => ({
            id: r.id,
            label: r.content.slice(0, 60),
            href: `/gestion/clients/${r.clientId}`,
          })),
        }))
        .catch(() => null),
    )
  }

  const settled = await Promise.all(jobs)
  const byCategory = new Map<string, SearchResultGroup>()
  for (const g of settled) {
    if (g && g.items.length > 0) byCategory.set(g.category, g)
  }
  const groups = CATEGORY_ORDER.filter((c) => byCategory.has(c)).map((c) => byCategory.get(c) as SearchResultGroup)

  // --- Audit (ADMIN uniquement, lecture seule — jamais de valeur de données renvoyée) ---
  if (opts?.audit === true && role === 'ADMIN' && like) {
    try {
      const rows = await db.$queryRawUnsafe<AuditRow[]>(
        `SELECT a."id", a."action", a."entity", a."createdAt", a."actorId"
         FROM "AuditLog" a
         WHERE a."meta" LIKE ? OR a."entity" LIKE ? OR a."action" LIKE ?
         ORDER BY a."createdAt" DESC
         LIMIT 5`,
        likePattern,
        likePattern,
        likePattern,
      )
      return {
        groups,
        audit: rows.map((r) => ({
          id: r.id,
          action: r.action,
          entity: r.entity,
          createdAt: r.createdAt.toISOString(),
          actorId: r.actorId,
        })),
      }
    } catch {
      return { groups }
    }
  }

  return { groups }
}
