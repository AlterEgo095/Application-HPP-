/**
 * Phase 8F-3 — Recherche clients FTS5 (D-P8F-1) + fallback LIKE.
 *
 * - clients_fts : table virtuelle FTS5 régulière (copie indexée name/email/
 *   phone/company, client_id UNINDEXED) maintenue par triggers SQL (migration
 *   phase8F — aucune route à modifier pour la synchronisation).
 * - SANITIZATION OBLIGATOIRE : la requête utilisateur n'atteint JAMAIS MATCH
 *   brute — chaque terme est quoté (`"terme"*`, guillemets internes doublés)
 *   et joint par AND implicite. Les opérateurs FTS5 (`AND OR NOT NEAR ( ) *`)
 *   deviennent du texte inoffensif à l'intérieur des phrases quotées.
 * - Fallback LIKE automatique : FTS5 indisponible (table absente, moteur sans
 *   FTS5, MATCH invalide) → LIKE contains sur les mêmes colonnes. Traçabilité
 *   du chemin via `source: 'fts5' | 'like'`.
 * - unicode61 rabote les accents (Marié ≈ Marie) et est case-insensitive.
 */
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'

/** Requête FTS5 sûr : `"t1"* "t2"*` (AND implicite) — injection impossible. */
export function sanitizeFtsQuery(query: string): string {
  const terms = query
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '""'))
    .filter((t) => t.length > 0 && /[a-z0-9\u00c0-\u024f]/i.test(t)) // terme sans alphanumérique → phrase vide → drop
    .slice(0, 8) // cap raisonnable — evite les requêtes géantes
  if (terms.length === 0) return ''
  return terms.map((t) => `"${t}"*`).join(' ')
}

export interface FtsClientRow {
  id: string
  name: string
  email: string | null
  phone: string | null
  company: string | null
  status: string
  source: string
  createdAt: Date
  assignedToUserId: string | null
}

export interface FtsSearchResult {
  items: FtsClientRow[]
  total: number
  source: 'fts5' | 'like'
  /** Vrai si le chemin FTS5 a été tenté mais a échoué (observabilité). */
  ftsError?: string
}

const CLIENT_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  company: true,
  status: true,
  source: true,
  createdAt: true,
  assignedToUserId: true,
} satisfies Prisma.ClientSelect

interface FtsOpts {
  /** Limite de résultats (défaut 20). */
  limit?: number
  /** Inclure les clients archivés (défaut false — liste active). */
  includeArchived?: boolean
  /** Forcer le chemin LIKE (tests — couverture du fallback). */
  forceLike?: boolean
  /** Forcer le chemin FTS5 (tests — assert le MATCH échappé). */
  forceFts?: boolean
}

/** Chemin LIKE (fallback) — mêmes colonnes, contains Prisma. */
async function searchClientsLike(query: string, limit: number, includeArchived: boolean): Promise<FtsSearchResult> {
  const s = query.trim()
  const where: Record<string, unknown> = includeArchived
    ? {}
    : { archivedAt: null }
  if (s) {
    where.OR = [
      { name: { contains: s } },
      { email: { contains: s } },
      { phone: { contains: s } },
      { company: { contains: s } },
    ]
  }
  const [rows, total] = await Promise.all([
    db.client.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit, select: CLIENT_SELECT }),
    db.client.count({ where }),
  ])
  return { items: rows as FtsClientRow[], total, source: 'like' }
}

/**
 * Recherche clients : FTS5 (MATCH échappé, rank BM25) → fallback LIKE.
 * Retourne toujours des résultats cohérents avec la liste LIKE.
 */
export async function searchClientsFTS(query: string, opts: FtsOpts = {}): Promise<FtsSearchResult> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50)
  const includeArchived = opts.includeArchived ?? false
  const q = query.trim()
  if (!q) return { items: [], total: 0, source: 'fts5' }

  if (!opts.forceLike) {
    try {
      const safe = sanitizeFtsQuery(q)
      if (!safe) return { items: [], total: 0, source: 'fts5' }
      // MATCH paramétré + rank BM25 : ordre de pertinence. Archived filtrés en SQL.
      const whereClause = includeArchived ? '' : `AND c."archivedAt" IS NULL`
      const rows = (await db.$queryRawUnsafe<{ id: string }[]>(
        `SELECT c.id FROM clients_fts f
           JOIN "Client" c ON c.id = f.client_id
          WHERE clients_fts MATCH ?
            ${whereClause}
          ORDER BY rank, c."createdAt" DESC
          LIMIT ?`,
        safe,
        limit,
      )) as { id: string }[]
      const ids = rows.map((r) => r.id)
      if (ids.length === 0) {
        // FTS5 OK mais 0 résultat → on ne bascule PAS en LIKE (résultat légitime)
        return { items: [], total: 0, source: 'fts5' }
      }
      const items = await db.client.findMany({ where: { id: { in: ids } }, select: CLIENT_SELECT })
      // conserver l'ordre de pertinence FTS
      const byId = new Map(items.map((i) => [i.id, i] as const))
      const ordered = ids.map((id) => byId.get(id)).filter((i): i is (typeof items)[number] => Boolean(i)) as FtsClientRow[]
      const countRows = (await db.$queryRawUnsafe<{ c: bigint }[]>(
        `SELECT COUNT(*) as c FROM clients_fts f JOIN "Client" c ON c.id = f.client_id WHERE clients_fts MATCH ? ${whereClause}`,
        safe,
      )) as { c: bigint }[]
      return { items: ordered, total: Number(countRows[0]?.c ?? ordered.length), source: 'fts5' }
    } catch (e) {
      // FTS5 indisponible / query invalide → fallback LIKE (traçable)
      const ftsError = e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200)
      const like = await searchClientsLike(q, limit, includeArchived)
      return { ...like, ftsError }
    }
  }

  return searchClientsLike(q, limit, includeArchived)
}

/** Vérifie la disponibilité FTS5 (table + moteur) — smoke / tests. */
export async function ftsAvailable(): Promise<boolean> {
  try {
    await db.$queryRawUnsafe(`SELECT count(*) FROM clients_fts LIMIT 1`)
    return true
  } catch {
    return false
  }
}
