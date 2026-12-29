/**
 * Machines à états du cycle commercial (Phase 3) — transitions strictes.
 * Toute transition non listée → HttpError 400 INVALID_TRANSITION (convention D-2 Phase 2).
 * La réponse par défaut sur les entités facturables est le refus (interdits §15).
 */
import { HttpError } from './hpp-errors'

// ---------- Devis ----------
// DRAFT → SENT (envoi) | CANCELLED (annulation)
// SENT → ACCEPTED | REFUSED | CANCELLED
// EXPIRED → SENT (relance avec prolongation — resendQuote)
// ACCEPTED : terminal (conversion commande via endpoint dédié)
// REFUSED / CANCELLED : terminaux
export const QUOTE_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['SENT', 'CANCELLED'],
  SENT: ['ACCEPTED', 'REFUSED', 'CANCELLED'],
  EXPIRED: ['SENT'], // relance uniquement
  ACCEPTED: [],
  REFUSED: [],
  CANCELLED: [],
}

export function assertQuoteTransition(from: string, to: string): void {
  if (!(QUOTE_TRANSITIONS[from] ?? []).includes(to)) {
    throw new HttpError(400, 'INVALID_TRANSITION', `Transition de devis impossible : ${from} → ${to}`)
  }
}

// ---------- Commandes ----------
// PENDING → CONFIRMED | CANCELLED
// CONFIRMED → IN_PROGRESS | CANCELLED
// IN_PROGRESS → DELIVERED | CANCELLED
// DELIVERED : terminal · CANCELLED : terminal
export const ORDER_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
}

export function assertOrderTransition(from: string, to: string): void {
  if (!(ORDER_TRANSITIONS[from] ?? []).includes(to)) {
    throw new HttpError(400, 'INVALID_TRANSITION', `Transition de commande impossible : ${from} → ${to}`)
  }
}

// ---------- Factures ----------
// DRAFT → ISSUED (émission, D-P3-1) | VOID (annulation sans numéro)
// ISSUED → VOID uniquement (numéro conservé, jamais réutilisé)
// VOID : terminal
export const INVOICE_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['ISSUED', 'VOID'],
  ISSUED: ['VOID'],
  VOID: [],
}

export function assertInvoiceTransition(from: string, to: string): void {
  if (!(INVOICE_TRANSITIONS[from] ?? []).includes(to)) {
    throw new HttpError(400, 'INVALID_TRANSITION', `Transition de facture impossible : ${from} → ${to}`)
  }
}

/**
 * Immuabilité facture (§7.2 — CRITIQUE LÉGAL) : toute mutation d'une facture
 * non-DRAFT est refusée 403 (interdits 25/27/37).
 */
export function assertInvoiceMutable(inv: { status: string }): void {
  if (inv.status !== 'DRAFT') {
    throw new HttpError(403, 'INVOICE_IMMUTABLE', 'Cette facture ne peut plus être modifiée (émise ou annulée)')
  }
}
