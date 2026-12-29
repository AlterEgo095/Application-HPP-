/**
 * hpp-money (Phase 3) — helpers monétaires PURS, client-safe.
 * ⚠ hpp-currency.ts importe hpp-errors (→ next/server) : interdit côté client.
 * Les composants client importent hpp-money ; les services serveur continuent
 * d'importer hpp-currency (source de vérité métier). Mêmes conventions de
 * calcul/format que hpp-currency pour un affichage cohérent.
 */
export const SUPPORTED_CURRENCIES = ['USD', 'CDF'] as const
export type Currency = (typeof SUPPORTED_CURRENCIES)[number]

export function isSupportedCurrency(c: string): c is Currency {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(c)
}

/** Arrondi monétaire 2 décimales (identique à hpp-currency.round2). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/** Groupage de milliers déterministe (séparateur espace insécable fine, sans Intl — #418). */
function groupDigits(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')
}

/**
 * Formatage affichage déterministe SSR/client :
 * 1 250,50 USD · 2 500 000 CDF (0 décimale pour CDF, 2 pour USD).
 */
export function formatAmount(amount: number, currency: string): string {
  const neg = amount < 0 ? '-' : ''
  const abs = round2(Math.abs(amount))
  const fixed = currency === 'CDF' ? abs.toFixed(0) : abs.toFixed(2)
  const [int, dec] = fixed.split('.')
  return `${neg}${groupDigits(int)}${dec ? `,${dec}` : ''} ${currency}`
}

/** Taux de change lisible : 2850 ou 2850,55. */
export function formatRate(rate: number): string {
  const r = round2(Math.abs(rate))
  const fixed = Number.isInteger(r) ? String(r) : r.toFixed(2)
  const [int, dec] = fixed.split('.')
  return `${groupDigits(int)}${dec ? `,${dec}` : ''}`
}

/** Équivalent USD d'un montant (CDF ÷ taux). Retourne null si taux absent/invalide. */
export function toUsd(amount: number, currency: string, exchangeRate?: number | null): number | null {
  if (currency === 'USD') return round2(amount)
  if (currency === 'CDF' && exchangeRate !== null && exchangeRate !== undefined && Number.isFinite(exchangeRate) && exchangeRate > 0) {
    return round2(amount / exchangeRate)
  }
  return null
}

/** Calcule les totaux d'affichage (pur client — miroir de hpp-currency côté serveur). */
export function computeTotalsDisplay(
  lines: { quantity: number; unitPrice: number }[],
  discount = 0,
  discountType?: 'PERCENT' | 'FIXED' | null,
  taxRate = 0,
): { subtotal: number; discountAmount: number; taxAmount: number; total: number } {
  const subtotal = round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0))
  let discountAmount = 0
  if (discount > 0) discountAmount = discountType === 'PERCENT' ? round2((subtotal * discount) / 100) : round2(discount)
  if (discountAmount > subtotal) discountAmount = subtotal
  const taxable = round2(subtotal - discountAmount)
  const taxAmount = round2((taxable * taxRate) / 100)
  return { subtotal, discountAmount, taxAmount, total: round2(taxable + taxAmount) }
}
