/**
 * Timeline unifiée (Phase 2 §3.2 onglet 1) — fusion de toutes les sources
 * client en flux chronologique DESC, paginé par curseur "before".
 * Sources : AuditLog, ClientNote, FollowUp, QuoteRequest, Quote, Order, Shipment, Payment, Claim, MessageThread, ClientTag.
 */
import { db } from '@/lib/db'

export interface TimelineEvent {
  id: string
  kind: string // NOTE | FOLLOWUP | QUOTE_REQUEST | QUOTE | ORDER | SHIPMENT | PAYMENT | CLAIM | MESSAGE | TAG | AUDIT
  icon: string
  title: string
  description?: string
  at: string // ISO
  ref?: string // lien interne ex: /gestion/quotes/xxx
}

const PAGE = 20

export async function getClientTimeline(clientId: string, before?: Date, limit = PAGE): Promise<TimelineEvent[]> {
  const events: TimelineEvent[] = []
  // Curseur "max" sûr pour SQLite/Prisma (année 3000) — pas de Date max JS (+275760 rejetée).
  const cursor = before ?? new Date(32503680000000)

  const [
    notes, followUps, quoteRequests, quotes, orders, shipments, payments, claims, threads, tags, audits,
  ] = await Promise.all([
    db.clientNote.findMany({
      where: { clientId, archivedAt: null, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, type: true, content: true, pinned: true, createdAt: true, author: { select: { name: true } } },
    }),
    db.followUp.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, title: true, status: true, dueAt: true, createdAt: true },
    }),
    db.quoteRequest.findMany({
      where: { convertedClientId: clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, reference: true, name: true, service: true, status: true, createdAt: true },
    }),
    db.quote.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, number: true, status: true, total: true, currency: true, createdAt: true },
    }),
    db.order.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, number: true, status: true, total: true, currency: true, createdAt: true },
    }),
    db.shipment.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, number: true, status: true, origin: true, destination: true, createdAt: true },
    }),
    db.payment.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, amount: true, currency: true, method: true, status: true, createdAt: true },
    }),
    db.claim.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, reference: true, subject: true, status: true, createdAt: true },
    }),
    db.messageThread.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, subject: true, lastMessageAt: true },
    }),
    db.clientTag.findMany({
      where: { clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, tag: true, color: true, createdAt: true },
    }),
    db.auditLog.findMany({
      where: { entity: 'Client', entityId: clientId, createdAt: { lt: cursor } },
      orderBy: { createdAt: 'desc' }, take: limit,
      select: { id: true, action: true, meta: true, createdAt: true, actor: { select: { name: true } } },
    }),
  ])

  for (const n of notes) {
    events.push({
      id: `note:${n.id}`, kind: 'NOTE', icon: 'note',
      title: `Note ${n.type.toLowerCase()}${n.pinned ? ' — épinglée' : ''} · ${n.author.name}`,
      description: n.content.slice(0, 200), at: n.createdAt.toISOString(),
    })
  }
  for (const f of followUps) {
    events.push({
      id: `followup:${f.id}`, kind: 'FOLLOWUP', icon: 'task',
      title: `Tâche : ${f.title}`, description: `Statut ${f.status} · échéance ${f.dueAt.toISOString().slice(0, 10)}`,
      at: f.createdAt.toISOString(),
    })
  }
  for (const r of quoteRequests) {
    events.push({
      id: `qr:${r.id}`, kind: 'QUOTE_REQUEST', icon: 'inbox',
      title: `Demande ${r.reference}`, description: `${r.service} · statut ${r.status}`, at: r.createdAt.toISOString(),
    })
  }
  for (const q of quotes) {
    events.push({
      id: `quote:${q.id}`, kind: 'QUOTE', icon: 'quote',
      title: `Devis ${q.number}`, description: `${q.total} ${q.currency} · statut ${q.status}`, at: q.createdAt.toISOString(),
    })
  }
  for (const o of orders) {
    events.push({
      id: `order:${o.id}`, kind: 'ORDER', icon: 'order',
      title: `Commande ${o.number}`, description: `${o.total} ${o.currency} · statut ${o.status}`, at: o.createdAt.toISOString(),
    })
  }
  for (const s of shipments) {
    events.push({
      id: `shipment:${s.id}`, kind: 'SHIPMENT', icon: 'package',
      title: `Expédition ${s.number}`, description: `${s.origin} → ${s.destination} · statut ${s.status}`, at: s.createdAt.toISOString(),
    })
  }
  for (const p of payments) {
    events.push({
      id: `payment:${p.id}`, kind: 'PAYMENT', icon: 'payment',
      title: `Paiement ${p.amount} ${p.currency}`, description: `${p.method} · statut ${p.status}`, at: p.createdAt.toISOString(),
    })
  }
  for (const c of claims) {
    events.push({
      id: `claim:${c.id}`, kind: 'CLAIM', icon: 'claim',
      title: `Réclamation ${c.reference}`, description: `${c.subject} · statut ${c.status}`, at: c.createdAt.toISOString(),
    })
  }
  for (const t of threads) {
    events.push({
      id: `msg:${t.id}`, kind: 'MESSAGE', icon: 'message',
      title: `Fil de messages${t.subject ? ` : ${t.subject}` : ''}`, at: t.lastMessageAt.toISOString(),
    })
  }
  for (const t of tags) {
    events.push({
      id: `tag:${t.id}`, kind: 'TAG', icon: 'tag',
      title: `Tag ajouté : ${t.tag}`, at: t.createdAt.toISOString(),
    })
  }
  for (const a of audits) {
    events.push({
      id: `audit:${a.id}`, kind: 'AUDIT', icon: 'audit',
      title: `${a.action} ${a.actor ? `· ${a.actor.name}` : ''}`,
      description: a.meta ?? undefined, at: a.createdAt.toISOString(),
    })
  }

  events.sort((a, b) => b.at.localeCompare(a.at))
  return events.slice(0, limit)
}

/** Fiche 360 : counts par onglet. */
export async function getClientCounts(clientId: string) {
  const [notes, followUpsPending, quoteRequests, quotes, orders, shipments, documents, payments, claims] =
    await Promise.all([
      db.clientNote.count({ where: { clientId, archivedAt: null } }),
      db.followUp.count({ where: { clientId, status: 'PENDING' } }),
      db.quoteRequest.count({ where: { convertedClientId: clientId } }),
      db.quote.count({ where: { clientId } }),
      db.order.count({ where: { clientId } }),
      db.shipment.count({ where: { clientId } }),
      db.document.count({ where: { clientId } }),
      db.payment.count({ where: { clientId } }),
      db.claim.count({ where: { clientId } }),
    ])
  return { notes, followUpsPending, quoteRequests, quotes, orders, shipments, documents, payments, claims }
}
