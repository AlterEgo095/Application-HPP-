/**
 * Devise USD / CDF (D4 + §7.5) — calculs de totaux et validation stricte.
 * D-P3-3 : un paiement dans une devise différente de la facture est REFUSÉ (pas de conversion).
 */
import { HttpError } from './hpp-errors'

export const SUPPORTED_CURRENCIES = ['USD', 'CDF'] as const
export type Currency = (typeof SUPPORTED_CURRENCIES)[number]

export function isSupportedCurrency(c: string): c is Currency {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(c)
}

/** Arrondi monétaire 2 décimales. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export interface LineInput {
  quantity: number
  unitPrice: number
}

export interface Totals {
  subtotal: number
  discountAmount: number
  taxAmount: number
  total: number
}

/**
 * Calcule sous-total / remise / TVA / total.
 * - discount PERCENT : % du sous-total ; FIXED : montant absolu (jamais > sous-total).
 * - TVA appliquée sur (sous-total − remise).
 */
export function computeTotals(
  lines: LineInput[],
  discount = 0,
  discountType?: 'PERCENT' | 'FIXED' | null,
  taxRate = 0,
): Totals {
  const subtotal = round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0))
  let discountAmount = 0
  if (discount > 0) {
    discountAmount = discountType === 'PERCENT' ? round2((subtotal * discount) / 100) : round2(discount)
  }
  if (discountAmount > subtotal) discountAmount = subtotal
  const taxable = round2(subtotal - discountAmount)
  const taxAmount = round2((taxable * taxRate) / 100)
  const total = round2(taxable + taxAmount)
  return { subtotal, discountAmount, taxAmount, total }
}

/**
 * Valide la devise + taux de change (§7.5) : CDF ⇒ exchangeRate obligatoire (> 0).
 * HttpError 400 CURRENCY_INVALID sinon.
 */
export function validateCurrency(currency: string, exchangeRate?: number | null): void {
  if (!isSupportedCurrency(currency)) {
    throw new HttpError(400, 'CURRENCY_INVALID', `Devise non supportée : ${currency} (USD ou CDF)`)
  }
  if (currency === 'CDF') {
    if (exchangeRate === null || exchangeRate === undefined || !Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      throw new HttpError(400, 'CURRENCY_INVALID', 'Le taux de change (exchangeRate) est obligatoire pour un devis/commande/facture en CDF')
    }
  }
}

/** Équivalent USD d'un montant CDF (pour affichage PDF/dashboard). */
export function toUsd(amount: number, currency: string, exchangeRate?: number | null): number | null {
  if (currency === 'USD') return round2(amount)
  if (currency === 'CDF' && exchangeRate && exchangeRate > 0) return round2(amount / exchangeRate)
  return null
}

/** Formatage affichage : 1 250,50 USD · 2 500 000 CDF (séparateur espace insécable fin). */
export function formatAmount(amount: number, currency: string): string {
  const formatted = amount.toLocaleString('fr-FR', { minimumFractionDigits: currency === 'CDF' ? 0 : 2, maximumFractionDigits: currency === 'CDF' ? 0 : 2 })
  return `${formatted} ${currency}`
}
