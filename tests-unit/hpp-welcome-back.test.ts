/**
 * Tests Phase 8C — lib hpp-welcome-back.ts (D-P8C-4).
 * Couvre : catégorisation <24h / 24h-7j / >7j, horloge incohérente, mapping
 * route→action (matching préfixe + fallback neutre), lecture/écriture défensives.
 */
import { describe, it, expect } from 'vitest'
import {
  classifyEntry,
  routeActionLabel,
  readWelcomeBackEntry,
  writeWelcomeBackEntry,
  WB_STORAGE_KEY,
} from '@/lib/hpp-welcome-back'

const DAY = 86_400_000

/** Stockage minimal en mémoire (injectable pour les tests). */
function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    dump: () => Object.fromEntries(map),
  }
}

describe('classifyEntry — TTL strict D-P8C-4', () => {
  const now = 1_800_000_000_000
  it('< 24h → RETURN_SOON', () => {
    expect(classifyEntry(now - 2 * 3_600_000, now)).toBe('RETURN_SOON')
    expect(classifyEntry(now - DAY + 1000, now)).toBe('RETURN_SOON')
  })
  it('24h-7j → RETURN_LATER', () => {
    expect(classifyEntry(now - DAY, now)).toBe('RETURN_LATER')
    expect(classifyEntry(now - 3 * DAY, now)).toBe('RETURN_LATER')
    expect(classifyEntry(now - 7 * DAY + 1000, now)).toBe('RETURN_LATER')
  })
  it('> 7j → NONE (rien)', () => {
    expect(classifyEntry(now - 7 * DAY, now)).toBe('NONE')
    expect(classifyEntry(now - 30 * DAY, now)).toBe('NONE')
  })
  it('horloge incohérente (timestamp futur) → NONE', () => {
    expect(classifyEntry(now + DAY, now)).toBe('NONE')
  })
})

describe('routeActionLabel — mapping sans PII', () => {
  it('mapping exact + sous-routes', () => {
    expect(routeActionLabel('/gestion/clients')).toBe('Gestion clients')
    expect(routeActionLabel('/gestion/shipments/abc123')).toBe('Gestion expéditions')
    expect(routeActionLabel('/portail/shipments/EXP-2026-0001')).toBe('Consultation expédition')
    expect(routeActionLabel('/portail/quotes')).toBe('Consultation devis')
    expect(routeActionLabel('/gestion/messages-bulk/new')).toBe('Messages en masse')
  })
  it('ignore query + hash', () => {
    expect(routeActionLabel('/gestion/clients?page=2#top')).toBe('Gestion clients')
  })
  it('route inconnue → libellé neutre générique (aucune donnée personnelle)', () => {
    expect(routeActionLabel('/quelque-chose/nouveau')).toBe('Navigation précédente')
  })
})

describe('read/write défensifs', () => {
  it('lecture d\'une entrée valide', () => {
    const s = memoryStorage({ [WB_STORAGE_KEY]: JSON.stringify({ lastPage: '/gestion/clients', lastAction: 'Gestion clients', timestamp: 123, dismissedAt: null }) })
    const e = readWelcomeBackEntry(s)
    expect(e?.lastPage).toBe('/gestion/clients')
    expect(e?.timestamp).toBe(123)
  })
  it('JSON corrompu → null (jamais de throw)', () => {
    const s = memoryStorage({ [WB_STORAGE_KEY]: '{oops' })
    expect(readWelcomeBackEntry(s)).toBeNull()
  })
  it('shape invalide (champs non string/number) → null', () => {
    const s = memoryStorage({ [WB_STORAGE_KEY]: JSON.stringify({ lastPage: 42, lastAction: null }) })
    expect(readWelcomeBackEntry(s)).toBeNull()
  })
  it('storage indisponible → null / écriture silencieuse', () => {
    expect(readWelcomeBackEntry(undefined)).toBeNull()
    expect(() => writeWelcomeBackEntry(undefined, { lastPage: '/', lastAction: 'x', timestamp: 1, dismissedAt: null })).not.toThrow()
  })
  it('écriture puis relecture roundtrip', () => {
    const s = memoryStorage()
    writeWelcomeBackEntry(s, { lastPage: '/portail/quotes', lastAction: 'Consultation devis', timestamp: 999, dismissedAt: null })
    const e = readWelcomeBackEntry(s)
    expect(e?.lastPage).toBe('/portail/quotes')
    expect(e?.timestamp).toBe(999)
  })
})
