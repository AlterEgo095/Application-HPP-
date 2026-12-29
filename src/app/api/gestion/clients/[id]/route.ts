/** Fiche 360° (Phase 2 §3.2) : GET client + relations + counts ; PATCH champs D7/statut/assigné ; DELETE = archivage soft. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { getClientCounts } from '@/lib/hpp-timeline'
import { softDeleteClient } from '@/lib/hpp-soft-delete'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const client = await db.client.findUnique({
    where: { id },
    include: {
      assignee: { select: { id: true, name: true } },
      tags: { orderBy: { createdAt: 'asc' }, select: { id: true, tag: true, color: true } },
      quotes: { orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, number: true, status: true, total: true, currency: true, createdAt: true } },
      orders: { orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, number: true, status: true, total: true, currency: true, createdAt: true } },
      shipments: { orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, number: true, status: true, origin: true, destination: true, createdAt: true } },
      documents: { orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, title: true, docType: true, mimeType: true, sizeBytes: true, createdAt: true } },
      payments: { orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, amount: true, currency: true, method: true, status: true, reference: true, createdAt: true } },
      claims: { orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, reference: true, subject: true, status: true, createdAt: true } },
      invoices: { orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, number: true, status: true, total: true, currency: true, createdAt: true } },
    },
  })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
  const counts = await getClientCounts(id)
  const quoteRequests = await db.quoteRequest.findMany({
    where: { convertedClientId: id },
    orderBy: { createdAt: 'desc' },
    take: 15,
    select: { id: true, reference: true, service: true, status: true, createdAt: true },
  })
  const { quotes, orders, shipments, documents, payments, claims, invoices, ...base } = client
  return NextResponse.json({ client: { ...base, quotes, orders, shipments, documents, payments, claims, invoices, quoteRequests }, counts })
}

const patchSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(24).optional().or(z.literal('')),
  address: z.string().max(200).optional().or(z.literal('')),
  city: z.string().max(80).optional().or(z.literal('')),
  country: z.string().max(80).optional().or(z.literal('')),
  nif: z.string().max(40).optional().or(z.literal('')),
  rccm: z.string().max(60).optional().or(z.literal('')),
  status: z.enum(['PENDING', 'ACTIVE', 'REJECTED']).optional(),
  assignedToUserId: z.string().nullable().optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const d = parsed.data
  const existing = await db.client.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })

  const updated = await db.client.update({
    where: { id },
    data: {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.email !== undefined ? { email: d.email ? d.email.toLowerCase() : null } : {}),
      ...(d.phone !== undefined ? { phone: d.phone || null } : {}),
      ...(d.address !== undefined ? { address: d.address || null } : {}),
      ...(d.city !== undefined ? { city: d.city || null } : {}),
      ...(d.country !== undefined ? { country: d.country || null } : {}),
      ...(d.nif !== undefined ? { nif: d.nif || null } : {}),
      ...(d.rccm !== undefined ? { rccm: d.rccm || null } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
      ...(d.assignedToUserId !== undefined ? { assignedToUserId: d.assignedToUserId || null } : {}),
    },
  })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_UPDATED',
    entity: 'Client', entityId: id, ip: g.ip, meta: { fields: Object.keys(d) },
  })
  return NextResponse.json({ ok: true, client: { id: updated.id, status: updated.status } })
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const reason = req.nextUrl.searchParams.get('reason') ?? undefined
  await softDeleteClient(id, g.session.sub, reason)
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_ARCHIVED',
    entity: 'Client', entityId: id, ip: g.ip, meta: { reason },
  })
  return NextResponse.json({ ok: true })
}
