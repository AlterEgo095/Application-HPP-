/**
 * Phase 7.8 — coverage hpp-money (helpers monétaires purs client-safe) +
 * complément hpp-currency (toUsd, formatAmount serveur).
 * Fonctions pures — pas de DB, pas de réseau.
 */
import { describe, expect, it } from 'vitest'
import {
  computeTotalsDisplay,
  formatAmount as formatAmountMoney,
  formatRate,
  isSupportedCurrency as isSupportedCurrencyMoney,
  round2 as round2Money,
  toUsd as toUsdMoney,
} from '@/lib/hpp-money'
import { formatAmount, toUsd } from '@/lib/hpp-currency'

describe('hpp-money — isSupportedCurrency / round2 (Phase 7.8)', () => {
  it('USD et CDF supportés, autres non', () => {
    expect(isSupportedCurrencyMoney('USD')).toBe(true)
    expect(isSupportedCurrencyMoney('CDF')).toBe(true)
    expect(isSupportedCurrencyMoney('EUR')).toBe(false)
    expect(isSupportedCurrencyMoney('')).toBe(false)
    expect(isSupportedCurrencyMoney('usd')).toBe(false)
  })

  it('round2 : arrondi 2 décimales, cas flottants pièges', () => {
    expect(round2Money(1.005)).toBe(1.01)
    expect(round2Money(2.675)).toBe(2.68)
    expect(round2Money(10.999)).toBe(11)
    // demi-division négative : Math.round arrondit vers +∞ → -1 (comportement source)
    expect(round2Money(-1.005)).toBe(-1)
    expect(round2Money(0.125)).toBe(0.13)
    expect(round2Money(3.14159)).toBe(3.14)
    expect(round2Money(0)).toBe(0)
  })
})

describe('hpp-money — formatAmount (Phase 7.8)', () => {
  it('USD : 2 décimales, groupage milliers', () => {
    expect(formatAmountMoney(1250.5, 'USD')).toBe('1\u202f250,50 USD')
    expect(formatAmountMoney(1234567.891, 'USD')).toBe('1\u202f234\u202f567,89 USD')
    expect(formatAmountMoney(0, 'USD')).toBe('0,00 USD')
    expect(formatAmountMoney(42, 'USD')).toBe('42,00 USD')
  })

  it('CDF : 0 décimale', () => {
    expect(formatAmountMoney(2500000, 'CDF')).toBe('2\u202f500\u202f000 CDF')
    expect(formatAmountMoney(99.6, 'CDF')).toBe('100 CDF')
  })

  it('négatif : signe conservé, groupage sur la valeur absolue', () => {
    expect(formatAmountMoney(-1250.5, 'USD')).toBe('-1\u202f250,50 USD')
  })

  it('arrondi interne avant formatage (98.999 → 99,00)', () => {
    expect(formatAmountMoney(98.999, 'USD')).toBe('99,00 USD')
  })
})

describe('hpp-money — formatRate (Phase 7.8)', () => {
  it('entier → sans décimales (groupage milliers conservé) ; décimal → 2 décimales', () => {
    expect(formatRate(2850)).toBe('2\u202f850')
    expect(formatRate(999)).toBe('999')
    expect(formatRate(2850.555)).toBe('2\u202f850,56') // round2 arrondit .555 → .56
    expect(formatRate(1234567.891)).toBe('1\u202f234\u202f567,89')
  })

  it('taux négatif → valeur absolue', () => {
    expect(formatRate(-2850.25)).toBe('2\u202f850,25')
  })
})

describe('hpp-money — toUsd (Phase 7.8)', () => {
  it('USD → arrondi direct', () => {
    expect(toUsdMoney(100.567, 'USD')).toBe(100.57)
    expect(toUsdMoney(50, 'USD')).toBe(50)
  })

  it('CDF avec taux valide → conversion', () => {
    expect(toUsdMoney(285000, 'CDF', 2850)).toBe(100)
    expect(toUsdMoney(142500, 'CDF', 2850)).toBe(50)
  })

  it('CDF sans taux / taux invalide → null', () => {
    expect(toUsdMoney(285000, 'CDF')).toBeNull()
    expect(toUsdMoney(285000, 'CDF', null)).toBeNull()
    expect(toUsdMoney(285000, 'CDF', 0)).toBeNull()
    expect(toUsdMoney(285000, 'CDF', -2850)).toBeNull()
    expect(toUsdMoney(285000, 'CDF', Number.NaN)).toBeNull()
  })

  it('devise inconnue → null', () => {
    expect(toUsdMoney(10, 'EUR', 1)).toBeNull()
  })
})

describe('hpp-money — computeTotalsDisplay (miroir client de computeTotals) (Phase 7.8)', () => {
  it('sans remise ni TVA', () => {
    expect(computeTotalsDisplay([{ quantity: 2, unitPrice: 150 }])).toEqual({
      subtotal: 300, discountAmount: 0, taxAmount: 0, total: 300,
    })
  })

  it('remise PERCENT puis TVA sur (sous-total − remise)', () => {
    const t = computeTotalsDisplay([{ quantity: 1, unitPrice: 200 }], 10, 'PERCENT', 16)
    expect(t).toEqual({ subtotal: 200, discountAmount: 20, taxAmount: 28.8, total: 208.8 })
  })

  it('remise FIXED', () => {
    const t = computeTotalsDisplay([{ quantity: 1, unitPrice: 200 }], 50, 'FIXED')
    expect(t.discountAmount).toBe(50)
    expect(t.total).toBe(150)
  })

  it('remise fixe > sous-total → plafonnée au sous-total (total 0)', () => {
    const t = computeTotalsDisplay([{ quantity: 1, unitPrice: 100 }], 500, 'FIXED')
    expect(t.discountAmount).toBe(100)
    expect(t.total).toBe(0)
  })

  it('plusieurs lignes cumulées', () => {
    const t = computeTotalsDisplay([
      { quantity: 1, unitPrice: 100 },
      { quantity: 3, unitPrice: 33.335 },
    ])
    expect(t.subtotal).toBe(200.01)
  })
})

describe('hpp-currency — complément toUsd / formatAmount (Phase 7.8)', () => {
  it('toUsd : USD direct, CDF avec taux, sinon null', () => {
    expect(toUsd(99.999, 'USD')).toBe(100)
    expect(toUsd(285000, 'CDF', 2850)).toBe(100)
    expect(toUsd(285000, 'CDF', null)).toBeNull()
    expect(toUsd(285000, 'CDF', undefined)).toBeNull()
    expect(toUsd(285000, 'CDF', 0)).toBeNull()
  })

  it('formatAmount : fr-FR avec devise, CDF sans décimales', () => {
    const usd = formatAmount(1250.5, 'USD')
    expect(usd).toContain('USD')
    expect(usd).toMatch(/1[\s\u202f\u00a0]?250[,.]50|1[\s\u202f\u00a0]?250,50/)
    const cdf = formatAmount(2500000, 'CDF')
    expect(cdf).toContain('CDF')
    expect(cdf).not.toContain(',')
  })
})
