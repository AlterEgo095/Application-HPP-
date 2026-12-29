/** Clients staff Phase 2 : GET liste paginée (recherche/filtres/tri) + POST création manuelle. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { parseClientListParams, listClients } from '@/lib/hpp-client-filters'
import { findClientByEmail, findClientByPhone } from '@/lib/hpp-dedupe'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const params = parseClientListParams(req.nextUrl.searchParams, g.session.sub)
  const result = await listClients(params)
  return NextResponse.json(result)
}

const createSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(24).optional().or(z.literal('')),
  company: z.string().max(120).optional().or(z.literal('')),
  address: z.string().max(200).optional().or(z.literal('')),
  city: z.string().max(80).optional().or(z.literal('')),
  country: z.string().max(80).optional().or(z.literal('')),
  initialNote: z.string().max(2000).optional().or(z.literal('')),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const d = parsed.data

  // Déduplication (§3.1) : 409 si email OU téléphone correspond à un client actif.
  const matchByEmail = await findClientByEmail(d.email)
  if (matchByEmail) {
    return NextResponse.json(
      { error: 'Client existant, voulez-vous voir sa fiche ?', existingId: matchByEmail.id },
      { status: 409 },
    )
  }
  const matchByPhone = await findClientByPhone(d.phone)
  if (matchByPhone) {
    return NextResponse.json(
      { error: 'Client existant avec ce téléphone, voulez-vous voir sa fiche ?', existingId: matchByPhone.id },
      { status: 409 },
    )
  }

  const created = await db.client.create({
    data: {
      name: d.name,
      email: d.email ? d.email.toLowerCase() : null,
      phone: d.phone || undefined,
      company: d.company || undefined,
      address: d.address || undefined,
      city: d.city || undefined,
      country: d.country || undefined,
      status: 'ACTIVE',
      source: 'STAFF',
      ...(d.initialNote
        ? { crmNotes: { create: { authorId: g.session.sub, type: 'NOTE', content: d.initialNote } } }
        : {}),
    },
  })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_CREATED',
    entity: 'Client', entityId: created.id, ip: g.ip, meta: { name: created.name },
  })
  return NextResponse.json({ ok: true, id: created.id })
}
