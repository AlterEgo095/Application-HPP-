'use client'

/**
 * Hook de liste commerce (Phase 3) — recherche debouncée 300 ms, filtres,
 * pagination infinie 20/page, refresh. Pattern commun aux 4 listes staff + portail.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/hpp-client'

export interface CommerceListFilters {
  status?: string
  currency?: string
  dateFrom?: string
  dateTo?: string
  clientId?: string
  method?: string
  year?: string
  source?: string
  minAmount?: number
  maxAmount?: number
  sort?: string
}

interface ListResponse<T> {
  items: T[]
  total: number
  nextCursor: number | null
}

export function useCommerceList<T>(basePath: string, extraKey: string = '') {
  const [search, setSearchRaw] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [filters, setFilters] = useState<CommerceListFilters>({})
  const [items, setItems] = useState<T[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  // Phase 8A (chantier 0) : compteur d'état (react-hooks/refs) — le ref en rendu
  // était une violation du lint v6 ; le comportement (re-fetch au refresh) est identique.
  const [reloadCounter, setReloadCounter] = useState(0)

  // Debounce recherche 300 ms
  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const buildQuery = useCallback(
    (p: number) => {
      const q = new URLSearchParams()
      q.set('page', String(p))
      q.set('limit', '20')
      if (searchDebounced) q.set('search', searchDebounced)
      for (const [k, v] of Object.entries(filters)) {
        if (v === undefined || v === null || v === '' || v === 'ALL') continue
        q.set(k, String(v))
      }
      return q.toString()
    },
    [searchDebounced, filters],
  )

  const queryKey = useMemo(() => `${buildQuery(1)}|${extraKey}`, [buildQuery, extraKey])

  // Chargement / rechargement (page 1)
  useEffect(() => {
    let cancelled = false
    // Reset en microtask (react-hooks/set-state-in-effect) — comportement identique :
    // le spinner passe actif avant la réponse réseau.
    queueMicrotask(() => {
      if (cancelled) return
      setLoading(true)
      setError(null)
    })
    api<ListResponse<T>>(`${basePath}?${buildQuery(1)}`)
      .then((r) => {
        if (cancelled) return
        setItems(r.items)
        setTotal(r.total)
        setPage(1)
        setHasMore(r.nextCursor !== null)
        setLoading(false)
      })
      .catch((e: Error) => {
        if (cancelled) return
        setError(e.message)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [queryKey, basePath])

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return
    setLoadingMore(true)
    api<ListResponse<T>>(`${basePath}?${buildQuery(page + 1)}`)
      .then((r) => {
        setItems((prev) => [...prev, ...r.items])
        setPage((p) => p + 1)
        setHasMore(r.nextCursor !== null)
        setLoadingMore(false)
      })
      .catch(() => setLoadingMore(false))
  }, [basePath, buildQuery, page, loading, loadingMore, hasMore])

  const refresh = useCallback(() => {
    setReloadCounter((c) => c + 1)
  }, [])

  // refresh() déclenche un re-fetch : utilise un compteur dans la clé
  const reloadKey = useMemo(() => `${queryKey}|${reloadCounter}`, [queryKey, reloadCounter])
  useEffect(() => {
    if (reloadCounter === 0) return
    let cancelled = false
    api<ListResponse<T>>(`${basePath}?${buildQuery(page)}`)
      .then((r) => {
        if (cancelled) return
        setItems((prev) => {
          // remplace la page courante en conservant les précédentes
          const keep = prev.slice(0, (page - 1) * 20)
          return [...keep, ...r.items]
        })
        setTotal(r.total)
        setHasMore(r.nextCursor !== null)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  return {
    search,
    setSearch: setSearchRaw,
    searchDebounced,
    filters,
    setFilters: (f: CommerceListFilters) => setFilters((prev) => ({ ...prev, ...f })),
    resetFilters: () => setFilters({}),
    items,
    total,
    loading,
    loadingMore,
    error,
    hasMore,
    loadMore,
    refresh,
  }
}
