import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { formatNumber, nextSequenceInTx, type SequenceType } from '@/lib/hpp-sequence'

/**
 * Teste la numérotation continue (D14 / §7.3) contre la DB SQLite LOCALE de
 * dev (db/custom.db — cf. tests-unit/setup.ts pour DATABASE_URL).
 *
 * Sécurité : on utilise un couple (type, year) dédié au test, jamais utilisé
 * en production (année 2099), et on purge la ligne SequenceCounter avant et
 * après : les compteurs réels de l'année courante ne sont pas touchés.
 */
const TEST_TYPE: SequenceType = 'QRC'
const TEST_YEAR = 2099

beforeAll(async () => {
  // État propre avant le test : supprime toute ligne résiduelle du couple test
  await db.sequenceCounter.deleteMany({ where: { type: TEST_TYPE, year: TEST_YEAR } })
})

afterAll(async () => {
  // Nettoyage final : la DB de dev est rendue dans son état initial
  await db.sequenceCounter.deleteMany({ where: { type: TEST_TYPE, year: TEST_YEAR } })
  await db.$disconnect()
})

describe('nextSequenceInTx (DB locale de dev)', () => {
  it('crée le compteur au 1er appel : { seq: 1, year } (upsert create)', async () => {
    const res = await db.$transaction((tx) => nextSequenceInTx(tx, TEST_TYPE, TEST_YEAR))

    expect(res).toEqual({ seq: 1, year: TEST_YEAR })

    // Le format numéro métier : HPP-2026-XXXX (4 chiffres)
    expect(formatNumber('HPP', res.year, res.seq)).toBe(`HPP-${TEST_YEAR}-0001`)
    expect(formatNumber('HPP', res.year, res.seq)).toMatch(/^HPP-\d{4}-\d{4}$/)
  })

  it('incrémente consécutivement (3 appels → seq +1 à chaque fois, jamais de trou)', async () => {
    const a = await db.$transaction((tx) => nextSequenceInTx(tx, TEST_TYPE, TEST_YEAR))
    const b = await db.$transaction((tx) => nextSequenceInTx(tx, TEST_TYPE, TEST_YEAR))
    const c = await db.$transaction((tx) => nextSequenceInTx(tx, TEST_TYPE, TEST_YEAR))

    expect(b.seq).toBe(a.seq + 1)
    expect(c.seq).toBe(b.seq + 1)
    expect(a.year).toBe(TEST_YEAR)
    expect(b.year).toBe(TEST_YEAR)
    expect(c.year).toBe(TEST_YEAR)

    // La ligne persistée reflète la dernière séquence servie
    const row = await db.sequenceCounter.findUnique({
      where: { type_year: { type: TEST_TYPE, year: TEST_YEAR } },
    })
    expect(row?.current).toBe(c.seq)
  })

  it("l\u2019année par défaut est l\u2019année courante — via un tx mocké (le compteur réel QRC de l\u2019année en cours n\u2019est PAS touché)", async () => {
    const currentYear = new Date().getFullYear()
    const upsertMock = vi.fn(async (args: {
      where: { type_year: { type: string; year: number } }
      update: { current: { increment: number } }
      create: { type: string; year: number; current: number }
    }) => ({ current: args.update.current.increment }))

    const fakeTx = { sequenceCounter: { upsert: upsertMock } }
    const res = await nextSequenceInTx(fakeTx, TEST_TYPE)

    expect(res.year).toBe(currentYear)
    expect(upsertMock).toHaveBeenCalledWith({
      where: { type_year: { type: TEST_TYPE, year: currentYear } },
      update: { current: { increment: 1 } },
      create: { type: TEST_TYPE, year: currentYear, current: 1 },
    })
  })
})

describe('formatNumber — format PREFIX-YYYY-NNNN', () => {
  it('padStart à 4 chiffres', () => {
    expect(formatNumber('HPP', 2026, 42)).toBe('HPP-2026-0042')
    expect(formatNumber('DEV', 2026, 1)).toBe('DEV-2026-0001')
    expect(formatNumber('FAC', 2025, 999)).toBe('FAC-2025-0999')
  })

  it('au-delà de 9999 : ne tronque pas (4 chiffres minimum)', () => {
    expect(formatNumber('EXP', 2026, 12345)).toBe('EXP-2026-12345')
  })

  it('tous les prefixes métier D14 (DEV | CMD | EXP | FAC | REC | QRC)', () => {
    const prefixes = ['DEV', 'CMD', 'EXP', 'FAC', 'REC', 'QRC'] as const
    prefixes.forEach((p, i) => {
      expect(formatNumber(p, 2026, i + 1)).toBe(`${p}-2026-000${i + 1}`)
    })
  })
})
