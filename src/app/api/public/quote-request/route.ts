/**
 * Endpoint public de demande de devis — LE point d'entrée officiel (D23=A).
 * Rate-limit 10/min/IP + honeypot + timing check (D11).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'
import { notifyStaff } from '@/lib/hpp-notify'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { computeDuplicateOf } from '@/lib/hpp-dedupe'

const schema = z.object({
  name: z.string().min(2).max(80),
  contact: z.string().min(5).max(60),
  email: z.string().email().max(120).optional().or(z.literal('')),
  service: z.string().min(2).max(80),
  origin: z.string().max(80).optional().or(z.literal('')),
  destination: z.string().max(80).optional().or(z.literal('')),
  message: z.string().max(2000).optional().or(z.literal('')),
  consent: z.boolean(),
  website: z.string().max(0).optional().or(z.undefined()), // honeypot : doit rester vide
  elapsedMs: z.number().int().optional(),
})

export async function POST(req: NextRequest) {
  const ip = clientIp(req)
  if (!(await checkRateLimit('public-quote', ip))) {
    return NextResponse.json({ error: 'Trop de demandes. Réessayez dans une minute.' }, { status: 429 })
  }
  const raw = await req.json().catch(() => null)
  if (raw && typeof raw.website === 'string' && raw.website.length > 0) {
    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 }) // honeypot rempli = bot
  }
  if (raw && typeof raw.elapsedMs === 'number' && raw.elapsedMs < 3000) {
    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 }) // timing check anti-bot
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  }
  const d = parsed.data
  if (!d.consent) return NextResponse.json({ error: 'Le consentement est requis.' }, { status: 400 })

  // AUDIT 2026-12-20 (CORR-1) : retry P2002 — si deux requêtes concurrentes
  // allouent la même référence (course hors transaction SQLite), on réalloue
  // une séquence fraîche jusqu'à 3 fois avant d'échouer.
  let created: { id: string; reference: string } | null = null
  let lastError: unknown = null
  for (let attempt = 0; attempt < 3 && !created; attempt++) {
    try {
      created = await db.$transaction(async (tx) => {
        const { seq, year } = await nextSequenceInTx(tx, 'QRC')
        const reference = formatNumber('HPP', year, seq)
        return tx.quoteRequest.create({
          data: {
            reference,
            name: d.name,
            contact: d.contact,
            email: d.email || null,
            service: d.service,
            origin: d.origin || null,
            destination: d.destination || null,
            message: d.message || null,
            consent: true,
            source: 'WEB',
            ip,
            userAgent: req.headers.get('user-agent') ?? null,
          },
        })
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        lastError = error
        continue
      }
      throw error
    }
  }
  if (!created) {
    console.error('[quote-request] allocation sequence echouee apres 3 tentatives', lastError)
    return NextResponse.json(
      { error: 'Erreur temporaire de numerotation. Reessayez.' },
      { status: 503 },
    )
  }

  // Déduplication auto (Phase 2 §3.3 — interdit 17) : pointe vers une demande
  // en cours partageant email OU téléphone. Post-create pour ne pas alourdir la transaction.
  const duplicateOfId = await computeDuplicateOf({ id: created.id, email: d.email, contact: d.contact })
  if (duplicateOfId) {
    await db.quoteRequest.update({ where: { id: created.id }, data: { duplicateOfId } })
  }

  await notifyStaff({
    type: 'QUOTE_REQUEST_NEW',
    title: `Nouvelle demande ${created.reference}`,
    body: `${d.name} — ${d.service} (${d.origin || '?'} vers ${d.destination || '?'})`,
    meta: { quoteRequestId: created.id },
  })
  await writeAuditLog({ action: 'CREATE', entity: 'QuoteRequest', entityId: created.id, meta: { reference: created.reference, duplicateOfId }, ip })
  return NextResponse.json({ ok: true, reference: created.reference, duplicateOfId, message: 'Demande transmise. Notre équipe vous contactera.' })
}
