/** Conversion QuoteRequest → Client (Phase 2 §3.3) — transaction atomique (interdit 16/17). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { findClientByEmail, findClientByPhone, findQuoteRequestDuplicates } from '@/lib/hpp-dedupe'

export const dynamic = 'force-dynamic'

const convertSchema = z.object({
  mode: z.enum(['merge', 'create', 'cancel']),
  mergeWithClientId: z.string().optional(),
  reason: z.string().max(500).optional(),
})

/** GET : recherche automatique de correspondances avant décision utilisateur. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const qr = await db.quoteRequest.findUnique({ where: { id } })
  if (!qr) return NextResponse.json({ error: 'Demande introuvable' }, { status: 404 })
  const byEmail = await findClientByEmail(qr.email)
  const byPhone = await findClientByPhone(qr.contact)
  const otherReqDups = await findQuoteRequestDuplicates({ id: qr.id, email: qr.email, contact: qr.contact })
  return NextResponse.json({
    matches: {
      clientByEmail: byEmail ? { id: byEmail.id, name: byEmail.name, email: byEmail.email } : null,
      clientByPhone: byPhone && byPhone.id !== byEmail?.id ? { id: byPhone.id, name: byPhone.name, phone: byPhone.phone } : null,
      otherRequests: otherReqDups.map((d) => ({ id: d.id, reference: d.reference, name: d.name, status: d.status })),
    },
  })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = convertSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const { mode, mergeWithClientId, reason } = parsed.data

  const qr = await db.quoteRequest.findUnique({ where: { id } })
  if (!qr) return NextResponse.json({ error: 'Demande introuvable' }, { status: 404 })
  // Déviation D-4 (DECISIONS_LOG) : la conversion est autorisée depuis NEW ou TRIAGED
  // (§3.3 : bouton « Convertir » visible pour les 2 statuts) — via l'endpoint dédié avec
  // déduplication obligatoire. La machine stricte reste appliquée sur PATCH /pipeline/[id].
  if (qr.status !== 'NEW' && qr.status !== 'TRIAGED') {
    return NextResponse.json(
      { error: 'INVALID_TRANSITION', message: `Conversion impossible depuis ${qr.status}`, details: { from: qr.status, to: 'CONVERTED' } },
      { status: 400 },
    )
  }

  if (mode === 'cancel') {
    return NextResponse.json({ ok: true, cancelled: true })
  }

  let targetClientId: string

  if (mode === 'merge') {
    if (!mergeWithClientId) return NextResponse.json({ error: 'mergeWithClientId requis' }, { status: 400 })
    const target = await db.client.findUnique({ where: { id: mergeWithClientId } })
    if (!target || target.archivedAt) return NextResponse.json({ error: 'Client cible introuvable ou archivé' }, { status: 404 })
    targetClientId = target.id
  } else {
    // mode create : raison obligatoire si un match avait été détecté.
    const byEmail = await findClientByEmail(qr.email)
    const byPhone = await findClientByPhone(qr.contact)
    if ((byEmail || byPhone) && (!reason || reason.trim().length < 3)) {
      return NextResponse.json({ error: 'Un client existe déjà : fusion recommandée ou raison obligatoire pour créer', matchFound: true }, { status: 409 })
    }
    const created = await db.client.create({
      data: {
        name: qr.name,
        email: qr.email ? qr.email.toLowerCase() : null,
        phone: qr.contact || null,
        status: 'ACTIVE',
        source: 'STAFF',
        notes: `Converti depuis ${qr.reference}`,
      },
    })
    targetClientId = created.id
  }

  // Transaction atomique : statut + liaisons + note timeline.
  const converted = await db.$transaction(async (tx) => {
    const client = await tx.client.findUnique({ where: { id: targetClientId }, select: { id: true, name: true } })
    if (!client) throw new Error('Client disparu pendant la conversion')
    await tx.quoteRequest.update({
      where: { id },
      data: { status: 'CONVERTED', convertedClientId: targetClientId, convertedAt: new Date(), convertedBy: g.session.sub },
    })
    await tx.clientNote.create({
      data: {
        clientId: targetClientId,
        authorId: g.session.sub,
        type: 'OTHER',
        content: `Demande fusionnée : ${qr.reference} (${qr.service}${qr.origin ? `, ${qr.origin}` : ''}${qr.destination ? ` → ${qr.destination}` : ''})`,
      },
    })
    return client
  })

  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'QUOTEREQUEST_CONVERTED',
    entity: 'QuoteRequest', entityId: id, ip: g.ip,
    meta: { mode, clientId: targetClientId, reference: qr.reference },
  })
  return NextResponse.json({ ok: true, clientId: targetClientId, clientName: converted.name })
}
