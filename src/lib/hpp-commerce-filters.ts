/**
 * Filtres de liste communs au cycle commercial (Phase 3) — devis / commandes / factures / paiements.
 * Pagination offset : query `page`/`limit` → réponse { items, nextCursor, total } (contrat UI D-P3-6).
 * nextCursor = page*limit si page*limit < total, sinon null.
 * Recherche : `contains` simple (SQLite est insensible à la casse pour l'ASCII par défaut).
 */
export interface CommerceListParams {
  page: number
  limit: number
  search?: string
  status?: string
  currency?: string
  clientId?: string
  dateFrom?: Date
  dateTo?: Date
  minAmount?: number
  maxAmount?: number
  sort: string
}

export function parseCommerceListParams(
  sp: URLSearchParams,
  allowedSorts: readonly string[],
  defaultSort: string,
): CommerceListParams {
  const limitRaw = parseInt(sp.get('limit') ?? '20', 10)
  const pageRaw = parseInt(sp.get('page') ?? '1', 10)
  const minRaw = parseFloat(sp.get('minAmount') ?? '')
  const maxRaw = parseFloat(sp.get('maxAmount') ?? '')
  const sortRaw = sp.get('sort') ?? defaultSort
  const dateFromRaw = sp.get('dateFrom') ?? undefined
  const dateToRaw = sp.get('dateTo') ?? undefined
  const parseDate = (v?: string) => {
    if (!v) return undefined
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? undefined : d
  }
  return {
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
    limit: Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 20, 1), 100),
    search: sp.get('search')?.trim() || undefined,
    status: sp.get('status')?.trim() || undefined,
    currency: sp.get('currency')?.trim() || undefined,
    clientId: sp.get('clientId')?.trim() || undefined,
    dateFrom: parseDate(dateFromRaw),
    dateTo: parseDate(dateToRaw),
    minAmount: Number.isFinite(minRaw) ? minRaw : undefined,
    maxAmount: Number.isFinite(maxRaw) ? maxRaw : undefined,
    sort: allowedSorts.includes(sortRaw) ? sortRaw : defaultSort,
  }
}

/** Plage createdAt gte/lte depuis dateFrom/dateTo (ISO). */
export function createdAtRange(
  p: Pick<CommerceListParams, 'dateFrom' | 'dateTo'>,
): { createdAt?: { gte?: Date; lte?: Date } } {
  if (!p.dateFrom && !p.dateTo) return {}
  return {
    createdAt: {
      ...(p.dateFrom ? { gte: p.dateFrom } : {}),
      ...(p.dateTo ? { lte: p.dateTo } : {}),
    },
  }
}

/** Réponse liste standard du contrat UI : { items, nextCursor, total }. */
export function paginated<T>(items: T[], page: number, limit: number, total: number) {
  return { items, nextCursor: page * limit < total ? page * limit : null, total }
}
