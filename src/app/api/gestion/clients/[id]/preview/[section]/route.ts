/**
 * Aperçu portail client (Phase 2 §3.10) — impersonation read-only.
 * SÉCURITÉ : RBAC ADMIN/COMMERCIAL ; clientId forcé depuis le PATH (jamais du body) ;
 * GET uniquement (toute mutation → 403) ; AuditLog CLIENT_PREVIEW_ACCESS sur chaque appel ;
 * rate limit 60/min ; withClientScope conceptuel : toutes les requêtes filtrées par
 * `where clientId = path.id` côté serveur.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'

export const dynamic = 'force-dynamic'

const SECTIONS = ['home', 'shipments', 'quotes', 'documents', 'claims', 'messages'] as const
type Section = (typeof SECTIONS)[number]

// Mutations explicitement interdites (§7 aperçu portail).
export async function POST() { return NextResponse.json({ error: 'Lecture seule' }, { status: 403 }) }
export async function PATCH() { return NextResponse.json({ error: 'Lecture seule' }, { status: 403 }) }
export async function DELETE() { return NextResponse.json({ error: 'Lecture seule' }, { status: 403 }) }
export async function PUT() { return NextResponse.json({ error: 'Lecture seule' }, { status: 403 }) }

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; section: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id, section } = await ctx.params
  if (!SECTIONS.includes(section as Section)) {
    return NextResponse.json({ error: 'Section inconnue' }, { status: 404 })
  }
  const ok = await checkRateLimit('gestion-preview', `${g.session.sub}:${clientIp(req)}`)
  if (!ok) return NextResponse.json({ error: 'Trop de requêtes' }, { status: 429 })

  // clientId vient du PATH — scope forcé (interdit 20).
  const client = await db.client.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, status: true, city: true, country: true },
  })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })

  let data: Record<string, unknown> = {}

  if (section === 'home') {
    const [shipments, quotes, docs, claims, notifs] = await Promise.all([
      db.shipment.count({ where: { clientId: id } }),
      db.quote.count({ where: { clientId: id } }),
      db.document.count({ where: { clientId: id } }),
      db.claim.count({ where: { clientId: id } }),
      db.notification.count({ where: { clientId: id, channel: 'IN_APP' } }),
    ])
    data = { client, stats: { shipments, quotes, documents: docs, claims, notifications: notifs } }
  } else if (section === 'shipments') {
    const items = await db.shipment.findMany({
      where: { clientId: id }, orderBy: { createdAt: 'desc' }, take: 30,
      select: { id: true, number: true, trackingId: true, origin: true, destination: true, mode: true, status: true, createdAt: true },
    })
    data = { items }
  } else if (section === 'quotes') {
    const items = await db.quote.findMany({
      where: { clientId: id }, orderBy: { createdAt: 'desc' }, take: 30,
      select: { id: true, number: true, status: true, total: true, currency: true, expiresAt: true, sentAt: true, createdAt: true },
    })
    data = { items }
  } else if (section === 'documents') {
    const items = await db.document.findMany({
      where: { clientId: id, isInternal: false }, orderBy: { createdAt: 'desc' }, take: 30,
      select: { id: true, uuid: true, docType: true, title: true, mimeType: true, sizeBytes: true, createdAt: true },
    })
    data = { items }
  } else if (section === 'claims') {
    const items = await db.claim.findMany({
      where: { clientId: id }, orderBy: { createdAt: 'desc' }, take: 30,
      select: { id: true, reference: true, subject: true, status: true, resolution: true, createdAt: true },
    })
    data = { items }
  } else if (section === 'messages') {
    const threads = await db.messageThread.findMany({
      where: { clientId: id }, orderBy: { lastMessageAt: 'desc' }, take: 20,
      select: { id: true, subject: true, lastMessageAt: true, messages: { orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, senderRole: true, body: true, createdAt: true } } },
    })
    data = { items: threads }
  }

  // Audit systématique (obligatoire §3.10).
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_PREVIEW_ACCESS',
    entity: 'Client', entityId: id, ip: clientIp(req), meta: { section },
  })
  return NextResponse.json(data)
}
