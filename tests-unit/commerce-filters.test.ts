/**
 * Phase 7.8 — coverage hpp-commerce-filters (filtres communs devis/commandes/
 * factures/paiements) : parseCommerceListParams (clamp, whitelist sort, dates,
 * montants), createdAtRange (gte/lte), paginated (contrat UI nextCursor/total).
 * Fonctions pures — pas de DB.
 */
import { describe, expect, it } from 'vitest'
import { createdAtRange, paginated, parseCommerceListParams } from '@/lib/hpp-commerce-filters'

const SORTS = ['recent', 'oldest', 'amount'] as const

describe('parseCommerceListParams (Phase 7.8)', () => {
  it('défauts : page 1, limit 20, sort par défaut', () => {
    const p = parseCommerceListParams(new URLSearchParams(), SORTS, 'recent')
    expect(p).toMatchObject({ page: 1, limit: 20, sort: 'recent' })
    expect(p.search).toBeUndefined()
    expect(p.status).toBeUndefined()
    expect(p.currency).toBeUndefined()
    expect(p.clientId).toBeUndefined()
    expect(p.dateFrom).toBeUndefined()
    expect(p.dateTo).toBeUndefined()
    expect(p.minAmount).toBeUndefined()
    expect(p.maxAmount).toBeUndefined()
  })

  it('clamp limit [1..100] et page ≥ 1', () => {
    expect(parseCommerceListParams(new URLSearchParams({ limit: '500' }), SORTS, 'recent').limit).toBe(100)
    expect(parseCommerceListParams(new URLSearchParams({ limit: '0' }), SORTS, 'recent').limit).toBe(1)
    expect(parseCommerceListParams(new URLSearchParams({ limit: 'abc' }), SORTS, 'recent').limit).toBe(20)
    expect(parseCommerceListParams(new URLSearchParams({ page: '0' }), SORTS, 'recent').page).toBe(1)
    expect(parseCommerceListParams(new URLSearchParams({ page: 'junk' }), SORTS, 'recent').page).toBe(1)
    expect(parseCommerceListParams(new URLSearchParams({ page: '7' }), SORTS, 'recent').page).toBe(7)
  })

  it('sort : whitelist sinon défaut', () => {
    expect(parseCommerceListParams(new URLSearchParams({ sort: 'amount' }), SORTS, 'recent').sort).toBe('amount')
    expect(parseCommerceListParams(new URLSearchParams({ sort: 'nope' }), SORTS, 'recent').sort).toBe('recent')
  })

  it('montants min/max : valides et invalides', () => {
    const p = parseCommerceListParams(new URLSearchParams({ minAmount: '12.5', maxAmount: '999' }), SORTS, 'recent')
    expect(p.minAmount).toBe(12.5)
    expect(p.maxAmount).toBe(999)
    const bad = parseCommerceListParams(new URLSearchParams({ minAmount: 'abc', maxAmount: '' }), SORTS, 'recent')
    expect(bad.minAmount).toBeUndefined()
    expect(bad.maxAmount).toBeUndefined()
  })

  it('dates ISO valides → Date ; invalides → undefined ; trim des champs texte', () => {
    const p = parseCommerceListParams(
      new URLSearchParams({
        dateFrom: '2026-01-01', dateTo: '2026-01-31', search: '  abc  ', status: ' SENT ', currency: ' USD ', clientId: ' CLI ',
      }),
      SORTS,
      'recent',
    )
    expect(p.dateFrom).toBeInstanceOf(Date)
    expect(p.dateFrom!.getUTCFullYear()).toBe(2026)
    expect(p.dateTo).toBeInstanceOf(Date)
    expect(p.search).toBe('abc')
    expect(p.status).toBe('SENT')
    expect(p.currency).toBe('USD')
    expect(p.clientId).toBe('CLI')
    const bad = parseCommerceListParams(new URLSearchParams({ dateFrom: 'not-a-date' }), SORTS, 'recent')
    expect(bad.dateFrom).toBeUndefined()
  })
})

describe('createdAtRange (Phase 7.8)', () => {
  it('aucune date → {}', () => {
    expect(createdAtRange({})).toEqual({})
  })

  it('dateFrom seule → gte ; dateTo seule → lte ; les deux → plage', () => {
    const from = new Date('2026-01-01T00:00:00Z')
    const to = new Date('2026-01-31T23:59:59Z')
    expect(createdAtRange({ dateFrom: from })).toEqual({ createdAt: { gte: from } })
    expect(createdAtRange({ dateTo: to })).toEqual({ createdAt: { lte: to } })
    expect(createdAtRange({ dateFrom: from, dateTo: to })).toEqual({ createdAt: { gte: from, lte: to } })
  })
})

describe('paginated — contrat UI { items, nextCursor, total } (Phase 7.8)', () => {
  it('page complète avec suite → nextCursor = page*limit', () => {
    const items = [1, 2, 3, 4, 5]
    expect(paginated(items, 1, 5, 12)).toEqual({ items, nextCursor: 5, total: 12 })
    expect(paginated([6, 7, 8, 9, 10], 2, 5, 12).nextCursor).toBe(10)
  })

  it('dernière page → nextCursor null', () => {
    expect(paginated([11, 12], 3, 5, 12).nextCursor).toBeNull()
    expect(paginated([], 1, 20, 0)).toEqual({ items: [], nextCursor: null, total: 0 })
  })

  it('page*limit == total → null (pas de page vide)', () => {
    expect(paginated([1, 2], 1, 2, 4).nextCursor).toBe(2)
    expect(paginated([3, 4], 2, 2, 4).nextCursor).toBeNull()
  })
})
