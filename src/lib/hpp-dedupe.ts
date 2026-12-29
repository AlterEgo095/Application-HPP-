/**
 * Déduplication (Phase 2 §3.3 conversion + §3.1 création).
 * Ordre déterministe : email exact (normalisé) PUIS téléphone exact.
 * computeDuplicateOf : à la création d'une QuoteRequest publique, pointe vers une
 * demande non convertie/archivée partageant email OU phone.
 */
import { db } from '@/lib/db'

export function normalizeEmail(e?: string | null): string | null {
  const v = e?.trim().toLowerCase()
  return v ? v : null
}

export function normalizePhone(p?: string | null): string | null {
  const v = p?.replace(/[\s\-().]/g, '').trim()
  return v ? v : null
}

/** Client existant par email (normalisé, insensible à la casse — LOWER en SQL). */
export async function findClientByEmail(email?: string | null) {
  const e = normalizeEmail(email)
  if (!e) return null
  const rows = await db.$queryRaw<{ id: string }[]>`SELECT id FROM Client WHERE email IS NOT NULL AND "archivedAt" IS NULL AND LOWER(email) = ${e} LIMIT 1`
  if (rows.length === 0) return null
  return db.client.findUnique({ where: { id: rows[0].id } })
}

/** Client existant par téléphone (normalisé en SQL, formats espaçés comparés). */
export async function findClientByPhone(phone?: string | null) {
  const p = normalizePhone(phone)
  if (!p) return null
  const rows = await db.$queryRaw<{ id: string }[]>`SELECT id FROM Client WHERE phone IS NOT NULL AND "archivedAt" IS NULL AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(phone,' ',''),'-',''),'(',''),')',''),'.','') = ${p} LIMIT 1`
  if (rows.length === 0) return null
  return db.client.findUnique({ where: { id: rows[0].id } })
}

/** Autres demandes en cours (NEW/TRIAGED) partageant email OU téléphone. */
export async function findQuoteRequestDuplicates(req: { id?: string; email?: string | null; contact?: string | null }) {
  const e = normalizeEmail(req.email)
  const p = normalizePhone(req.contact)
  if (!e && !p) return []
  const recent = await db.quoteRequest.findMany({
    where: { status: { in: ['NEW', 'TRIAGED'] }, ...(req.id ? { id: { not: req.id } } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, reference: true, email: true, contact: true, name: true, status: true },
  })
  return recent.filter(
    (r) => normalizeEmail(r.email) === e || normalizePhone(r.contact) === p,
  )
}

/**
 * computeDuplicateOf — appelé à la création d'une QuoteRequest (formulaire public).
 * Renvoie l'id de la demande d'origine si un doublon probable existe.
 */
export async function computeDuplicateOf(input: { id: string; email?: string | null; contact: string }): Promise<string | null> {
  const dups = await findQuoteRequestDuplicates(input)
  return dups.length > 0 ? dups[0].id : null
}

/** Résultat structuré de la recherche de correspondance client avant conversion. */
export async function findClientMatches(email?: string | null, phone?: string | null) {
  const byEmail = await findClientByEmail(email)
  const byPhone = await findClientByPhone(phone)
  return {
    byEmail: byEmail && !byPhone ? byEmail : byEmail,
    byPhone: byPhone && byPhone.id !== byEmail?.id ? byPhone : null,
    best: byEmail ?? byPhone,
  }
}
