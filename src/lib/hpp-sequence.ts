/**
 * Numérotation continue immuable (D14 / §7.3) : SequenceCounter + transaction,
 * jamais de trou. Types : DEV | CMD | EXP | FAC | REC | QRC | PAY.
 *
 * AUDIT 2026-12-20 (CORR-1) : auto-réconciliation du compteur sur le maximum
 * réel des références existantes de l'année avant allocation. Protège contre
 * les restores de DB / seeds manuels laissant le compteur en retard —
 * sinon P2002 (unique reference) en boucle et API 500 silencieuse.
 */
import { Prisma } from '@prisma/client'

export type SequenceType = 'DEV' | 'CMD' | 'EXP' | 'FAC' | 'REC' | 'QRC' | 'PAY' | 'MSG' | 'GRP'

/** Mapping type -> modèle Prisma portant la référence numérotée (préfixe intégral). */
const SEQUENCE_SOURCE: Record<
  SequenceType,
  { model: 'quoteRequest' | 'quote' | 'order' | 'shipment' | 'invoice' | 'claim' | 'payment' | 'massMessage' | 'containerGroup'; field: string; prefix: string }
> = {
  QRC: { model: 'quoteRequest', field: 'reference', prefix: 'HPP' },
  DEV: { model: 'quote', field: 'number', prefix: 'DEV' },
  CMD: { model: 'order', field: 'number', prefix: 'CMD' },
  EXP: { model: 'shipment', field: 'number', prefix: 'EXP' },
  FAC: { model: 'invoice', field: 'number', prefix: 'FAC' },
  REC: { model: 'claim', field: 'reference', prefix: 'REC' },
  PAY: { model: 'payment', field: 'reference', prefix: 'PAY' },
  MSG: { model: 'massMessage', field: 'reference', prefix: 'MSG' },
  GRP: { model: 'containerGroup', field: 'reference', prefix: 'GRP' },
}

/** Renvoie {seq, year} incrémenté atomiquement. À appeler DANS la transaction métier. */
export async function nextSequenceInTx(
  tx: Prisma.TransactionClient,
  type: SequenceType,
  year = new Date().getFullYear(),
): Promise<{ seq: number; year: number }> {
  const src = SEQUENCE_SOURCE[type]
  const yearPrefix = `${src.prefix}-${year}-`

  // --- Self-healing (CORR-1) : max réel des références de l'année ---
  // Actif uniquement sur un vrai tx Prisma (findUnique + délégate modèle
  // disponibles). Sur un tx restreint/mocké (tests), on conserve le chemin
  // historique upsert+increment à l'identique.
  const txAny = tx as unknown as Record<string, unknown>
  const counterClient = tx.sequenceCounter as unknown as Record<string, unknown>
  const delegate = txAny[src.model] as
    | { findMany: (args: Record<string, unknown>) => Promise<Array<Record<string, unknown>>> }
    | undefined
  const canSelfHeal =
    typeof counterClient?.findUnique === 'function' &&
    typeof delegate?.findMany === 'function'

  if (!canSelfHeal) {
    const counter = await tx.sequenceCounter.upsert({
      where: { type_year: { type, year } },
      update: { current: { increment: 1 } },
      create: { type, year, current: 1 },
    })
    return { seq: counter.current, year }
  }

  // Format fixe XXX-YYYY-NNNN (4 chiffres) : l'ordre lexical suit l'ordre
  // numérique tant que NNNN reste sur 4 chiffres (garde de format < 10000).
  const rows = await delegate!.findMany({
    where: { [src.field]: { startsWith: yearPrefix } },
    select: { [src.field]: true },
    orderBy: { [src.field]: 'desc' },
    take: 500,
  })
  let maxSeq = 0
  for (const row of rows) {
    const value = String(row[src.field] ?? '')
    const match = value.match(/-(\d{4,})$/)
    if (match) maxSeq = Math.max(maxSeq, parseInt(match[1], 10))
  }

  const existing = await tx.sequenceCounter.findUnique({
    where: { type_year: { type, year } },
  })

  if (!existing || existing.current < maxSeq) {
    // Compteur en retard (restore DB, seed manuel) : on alloue directement
    // maxSeq + 1 — première référence libre, aucun trou créé.
    const next = maxSeq + 1
    const counter = await tx.sequenceCounter.upsert({
      where: { type_year: { type, year } },
      update: { current: next },
      create: { type, year, current: Math.max(1, next) },
    })
    return { seq: counter.current, year }
  }

  const counter = await tx.sequenceCounter.upsert({
    where: { type_year: { type, year } },
    update: { current: { increment: 1 } },
    create: { type, year, current: 1 },
  })
  return { seq: counter.current, year }
}

/** Format NUM-YYYY-NNNN (4 chiffres). */
export function formatNumber(prefix: string, year: number, seq: number) {
  return `${prefix}-${year}-${String(seq).padStart(4, '0')}`
}
