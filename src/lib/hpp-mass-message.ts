/**
 * Phase 8C — Messagerie en masse (D-P8C-1..7).
 *
 * Règles verrouillées :
 * - Enums STRICTS : 4 catégories (D-P8C-1), 5 targetTypes (D-P8C-2), 3 canaux (D-P8C-3).
 * - AUCUN envoi sans preview : count + sample 5 + estimé delivery (l'API re-check le
 *   count au send — drift → 400, jamais d'envoi partiel silencieux).
 * - AUCUN envoi sans audit `MASS_MESSAGE_SENT` (writeAuditLog §7.1).
 * - Rate limit 5/min/user sur preview ET send (D-P8C-5) — bucket `mass-message`.
 * - Transaction atomique : séquence MSG-YYYY-NNNN (D14) + batch Notification chunks 100.
 * - Push Web Push fire-and-forget HORS tx (règle interdit 2) ; email defer PENDING
 *   (SMTP dormant → deliveryStatus PENDING, fallback silencieux — D-P8C-3).
 * - Aucun hard delete : MassMessage immutable, SavedRecipientList soft-delete.
 */
import { db } from '@/lib/db'
import { z } from 'zod'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { writeAuditLog } from '@/lib/hpp-audit'
import { checkRateLimit } from '@/lib/hpp-rate-limit'

// ---------- Enums stricts ----------

export const MASS_CATEGORIES = ['ANNOUNCEMENT', 'MEETING', 'INFO', 'ALERT'] as const
export const MASS_TARGET_TYPES = ['ALL_CLIENTS', 'ALL_STAFF', 'TAG', 'GROUP', 'CUSTOM_LIST'] as const
export const MASS_CHANNELS = ['IN_APP', 'PUSH', 'EMAIL'] as const

export type MassCategory = (typeof MASS_CATEGORIES)[number]
export type MassTargetType = (typeof MASS_TARGET_TYPES)[number]
export type MassChannel = (typeof MASS_CHANNELS)[number]

export const STAFF_ROLES = ['ADMIN', 'COMMERCIAL', 'OPERATIONS'] as const

// ---------- Erreurs typées (l'API mappe code -> statut HTTP) ----------

export type MassMessageErrorCode =
  | 'INVALID_INPUT' // 400
  | 'EMPTY_RECIPIENTS' // 400
  | 'TARGET_MISSING' // 400
  | 'COUNT_DRIFT' // 400 (re-check preview -> send)
  | 'RATE_LIMIT' // 429

export class MassMessageError extends Error {
  constructor(
    public code: MassMessageErrorCode,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'MassMessageError'
  }
}

/** Mapper MassMessageError -> réponse HTTP (400 / 429 / 500) pour les routes API. */
export function massErrorRes(err: unknown): { status: number; body: { error: string; code?: string; details?: Record<string, unknown> } } {
  if (err instanceof MassMessageError) {
    const status = err.code === 'RATE_LIMIT' ? 429 : 400
    return { status, body: { error: err.message, code: err.code, details: err.details } }
  }
  console.error('[mass-message] erreur inattendue', err)
  return { status: 500, body: { error: 'Erreur serveur' } }
}

// ---------- Validation d'entrée ----------

export const massMessageInputSchema = z
  .object({
    category: z.enum(MASS_CATEGORIES),
    title: z.string().trim().min(3, 'Titre requis (3-120)').max(120),
    content: z.string().trim().min(1, 'Contenu requis').max(4000),
    channels: z.array(z.enum(MASS_CHANNELS)).min(1, 'Au moins un canal').max(3),
    targetType: z.enum(MASS_TARGET_TYPES),
    targetData: z.record(z.string(), z.unknown()).default({}),
  })
  .superRefine((v, ctx) => {
    if (v.targetType === 'TAG' && !String(v.targetData.tag ?? '').trim()) {
      ctx.addIssue({ code: 'custom', message: 'Tag requis pour la cible TAG', path: ['targetData', 'tag'] })
    }
    if (v.targetType === 'GROUP' && !String(v.targetData.listId ?? '').trim()) {
      ctx.addIssue({ code: 'custom', message: 'Liste sauvegardée requise pour la cible GROUP', path: ['targetData', 'listId'] })
    }
    if (v.targetType === 'CUSTOM_LIST') {
      const ids = v.targetData.clientIds
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every((i) => typeof i === 'string' && i.trim() !== '')) {
        ctx.addIssue({ code: 'custom', message: 'clientIds non vide requis pour la cible CUSTOM_LIST', path: ['targetData', 'clientIds'] })
      }
    }
  })

export type MassMessageInput = z.infer<typeof massMessageInputSchema>

// ---------- Résolution des destinataires (D-P8C-2) ----------

export interface RecipientResolution {
  clientIds: string[]
  staffIds: string[]
  total: number
  breakdown: { clients: number; staff: number; filtered: number }
}

/** Filtre clients actifs non-archivés (base commune de toute cible client). */
const ACTIVE_CLIENTS = { status: 'ACTIVE', archivedAt: null } as const

export async function resolveRecipients(
  targetType: MassTargetType,
  targetData: Record<string, unknown> = {},
): Promise<RecipientResolution> {
  const clientIds = new Set<string>()
  const staffIds = new Set<string>()
  let filtered = 0

  switch (targetType) {
    case 'ALL_CLIENTS': {
      const rows = await db.client.findMany({ where: ACTIVE_CLIENTS, select: { id: true } })
      rows.forEach((c) => clientIds.add(c.id))
      break
    }
    case 'ALL_STAFF': {
      const rows = await db.user.findMany({
        where: { role: { in: [...STAFF_ROLES] }, isActive: true },
        select: { id: true },
      })
      rows.forEach((u) => staffIds.add(u.id))
      break
    }
    case 'TAG': {
      const tag = String(targetData.tag ?? '').trim()
      if (!tag) throw new MassMessageError('INVALID_INPUT', 'Tag requis pour la cible TAG')
      const rows = await db.clientTag.findMany({
        where: { tag, client: ACTIVE_CLIENTS },
        select: { clientId: true },
        distinct: ['clientId'],
      })
      rows.forEach((t) => clientIds.add(t.clientId))
      break
    }
    case 'GROUP': {
      const listId = String(targetData.listId ?? '').trim()
      const list = await db.savedRecipientList.findFirst({ where: { id: listId, deletedAt: null } })
      if (!list) throw new MassMessageError('TARGET_MISSING', 'Liste sauvegardée introuvable')
      const requested = safeParseIds(list.clientIds)
      const rows = await db.client.findMany({ where: { id: { in: requested }, ...ACTIVE_CLIENTS }, select: { id: true } })
      rows.forEach((c) => clientIds.add(c.id))
      filtered = requested.length - rows.length
      break
    }
    case 'CUSTOM_LIST': {
      const requested = Array.isArray(targetData.clientIds) ? safeParseIds(JSON.stringify(targetData.clientIds)) : []
      if (requested.length === 0) throw new MassMessageError('INVALID_INPUT', 'clientIds non vide requis pour la cible CUSTOM_LIST')
      const rows = await db.client.findMany({ where: { id: { in: requested }, ...ACTIVE_CLIENTS }, select: { id: true } })
      rows.forEach((c) => clientIds.add(c.id))
      filtered = requested.length - rows.length
      break
    }
    default: {
      // Unreachable — enum strict ; garde de type pour les valeurs hors enum
      throw new MassMessageError('INVALID_INPUT', `targetType invalide: ${String(targetType)}`)
    }
  }

  return {
    clientIds: [...clientIds],
    staffIds: [...staffIds],
    total: clientIds.size + staffIds.size,
    breakdown: { clients: clientIds.size, staff: staffIds.size, filtered },
  }
}

function safeParseIds(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
  } catch {
    return []
  }
}

// ---------- Preview (obligatoire avant send) ----------

export interface MassPreview {
  total: number
  breakdown: RecipientResolution['breakdown']
  sample: { id: string; name: string; kind: 'client' | 'staff' }[]
  delivery: { inApp: number; push: number; email: number }
}

export async function previewMassMessage(
  input: MassMessageInput,
  opts?: { rateLimitKey?: string },
): Promise<MassPreview> {
  if (opts?.rateLimitKey) await consumeMassRateLimit(opts.rateLimitKey)

  const resolution = await resolveRecipients(input.targetType, input.targetData)
  if (resolution.total === 0) {
    throw new MassMessageError('EMPTY_RECIPIENTS', 'Aucun destinataire pour cette cible', { breakdown: resolution.breakdown })
  }

  const { clientIds, staffIds } = resolution

  // Sample 5 : clients d'abord, puis staff
  const clientSample = clientIds.length
    ? await db.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, name: true }, take: 5 })
    : []
  const staffSample = clientSample.length < 5 && staffIds.length
    ? await db.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true }, take: 5 - clientSample.length })
    : []

  // Estimé delivery : push = subscriptions actives des destinataires ; email = users liés actifs
  const userMatch = { user: { OR: [{ clientId: { in: clientIds } }, ...(staffIds.length ? [{ id: { in: staffIds } }] : [])] } }
  const [push, email] = await Promise.all([
    db.pushSubscription.count({ where: userMatch }),
    db.user.count({ where: { isActive: true, OR: [{ clientId: { in: clientIds } }, ...(staffIds.length ? [{ id: { in: staffIds } }] : [])] } }),
  ])

  return {
    total: resolution.total,
    breakdown: resolution.breakdown,
    sample: [
      ...clientSample.map((c) => ({ id: c.id, name: c.name, kind: 'client' as const })),
      ...staffSample.map((u) => ({ id: u.id, name: u.name, kind: 'staff' as const })),
    ].slice(0, 5),
    delivery: { inApp: resolution.total, push, email },
  }
}

/** Rate limit 5/min/user (D-P8C-5) — consomme le bucket `mass-message`. */
export async function consumeMassRateLimit(key: string): Promise<void> {
  const ok = await checkRateLimit('mass-message', key)
  if (!ok) {
    throw new MassMessageError('RATE_LIMIT', 'Limite de 5 messages par minute atteinte — réessayez dans un instant')
  }
}

// ---------- Send (transaction atomique) ----------

export interface MassSendActor {
  id: string
  role?: string
  ip?: string
}

export interface MassSendResult {
  id: string
  reference: string
  category: MassCategory
  recipientCount: number
  sentCount: number
  failedCount: number
  breakdown: RecipientResolution['breakdown']
}

const CHUNK_SIZE = 100

type RecipientRow = { clientId: string | null; userId: string | null }

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

export async function sendMassMessage(
  rawInput: unknown,
  actor: MassSendActor,
  opts?: { expectedCount?: number },
): Promise<MassSendResult> {
  // 1. Validation stricte (enums + champs) — 400 si invalide
  const parsed = massMessageInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new MassMessageError('INVALID_INPUT', 'Requête invalide', { issues: parsed.error.issues })
  }
  const input = parsed.data

  // 2. Rate limit 5/min/user (D-P8C-5)
  await consumeMassRateLimit(actor.id)

  // 3. Résolution fraîche à l'instant du send
  const resolution = await resolveRecipients(input.targetType, input.targetData)
  if (resolution.total === 0) {
    throw new MassMessageError('EMPTY_RECIPIENTS', 'Aucun destinataire pour cette cible', { breakdown: resolution.breakdown })
  }

  // 4. Re-check count obligatoire (protection drift preview -> send) — écart => 400
  if (typeof opts?.expectedCount === 'number' && opts.expectedCount !== resolution.total) {
    throw new MassMessageError('COUNT_DRIFT', 'La cible a changé depuis la preview — relancez la preview', {
      expectedCount: opts.expectedCount,
      actualCount: resolution.total,
    })
  }

  const channels = normalizeChannels(input.channels)
  const withEmail = channels.includes('EMAIL')
  const withPush = channels.includes('PUSH')
  const title = input.title
  const body = input.content

  // 5. Transaction atomique : séquence + MassMessage + batch Notification (chunks 100)
  const result = await db.$transaction(async (tx) => {
    const { seq, year } = await nextSequenceInTx(tx, 'MSG')
    const reference = formatNumber('MSG', year, seq)

    const created = await tx.massMessage.create({
      data: {
        reference,
        category: input.category,
        title,
        content: body,
        channels: JSON.stringify(channels),
        targetType: input.targetType,
        targetData: JSON.stringify(input.targetData),
        sentAt: new Date(),
        sentBy: actor.id,
        recipientCount: resolution.total,
      },
    })

    // Lignes IN_APP : clientId pour les clients (lecture portail par clientId), userId pour le staff
    const inAppRows: RecipientRow[] = [
      ...resolution.clientIds.map((clientId) => ({
        clientId,
        userId: null as string | null,
      })),
      ...resolution.staffIds.map((userId) => ({ clientId: null as string | null, userId })),
    ]

    // Lignes EMAIL defer (file PENDING — SMTP dormant => fallback silencieux D-P8C-3)
    let emailRows: RecipientRow[] = []
    if (withEmail) {
      const users = await tx.user.findMany({
        where: { isActive: true, OR: [{ clientId: { in: resolution.clientIds } }, ...(resolution.staffIds.length ? [{ id: { in: resolution.staffIds } }] : [])] },
        select: { id: true, clientId: true },
      })
      emailRows = users.map((u) => ({ clientId: u.clientId, userId: u.clientId ? null : u.id }))
    }

    const baseRow = {
      type: 'MASS_MESSAGE',
      category: input.category,
      title,
      body,
      meta: JSON.stringify({ reference, massMessageId: created.id, category: input.category }),
    }

    let sentCount = 0
    for (const batch of chunk(inAppRows, CHUNK_SIZE)) {
      await tx.notification.createMany({
        data: batch.map((r) => ({ ...baseRow, channel: 'IN_APP', deliveryStatus: 'SENT', clientId: r.clientId, userId: r.userId })),
      })
      sentCount += batch.length
    }
    for (const batch of chunk(emailRows, CHUNK_SIZE)) {
      await tx.notification.createMany({
        data: batch.map((r) => ({ ...baseRow, channel: 'EMAIL', deliveryStatus: 'PENDING', clientId: r.clientId, userId: r.userId })),
      })
    }

    await tx.massMessage.update({
      where: { id: created.id },
      data: { sentCount, failedCount: 0 },
    })

    return { id: created.id, reference, sentCount, failedCount: 0, metaPayload: { reference, massMessageId: created.id, category: input.category } }
  })

  // 6. Push fire-and-forget HORS tx (jamais bloquant) — un seul par destinataire
  if (withPush) {
    void (async () => {
      const { sendPushSafe } = await import('@/lib/hpp-push')
      const payload = { title, body: body.slice(0, 140), url: '/portail/notifications', data: { reference: result.reference } }
      for (const clientId of resolution.clientIds) await sendPushSafe({ clientId }, payload)
      for (const userId of resolution.staffIds) await sendPushSafe({ userId }, payload)
    })().catch((err) => console.error('[mass-message] push ignorée', err))
  }

  // 7. Audit obligatoire (MASS_MESSAGE_SENT)
  await writeAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'MASS_MESSAGE_SENT',
    entity: 'MassMessage',
    entityId: result.id,
    meta: {
      reference: result.reference,
      category: input.category,
      targetType: input.targetType,
      channels,
      recipientCount: resolution.total,
      breakdown: resolution.breakdown,
    },
    ip: actor.ip,
  })

  return {
    id: result.id,
    reference: result.reference,
    category: input.category,
    recipientCount: resolution.total,
    sentCount: result.sentCount,
    failedCount: result.failedCount,
    breakdown: resolution.breakdown,
  }
}

/** IN_APP toujours présent (canal de base), dédoublonné, ordre stable. */
export function normalizeChannels(channels: readonly MassChannel[]): MassChannel[] {
  const set = new Set<MassChannel>(['IN_APP', ...channels])
  return MASS_CHANNELS.filter((c) => set.has(c))
}

// ---------- Lecture / listing (8C-2) ----------

export async function getMassMessageById(id: string) {
  const msg = await db.massMessage.findUnique({
    where: { id },
    include: { sender: { select: { id: true, name: true, role: true } } },
  })
  if (!msg) return null
  return { ...msg, channels: safeParseChannels(msg.channels), targetData: safeParseObject(msg.targetData) }
}

export async function listMassMessages(opts?: { category?: MassCategory; page?: number; pageSize?: number }) {
  const page = Math.max(1, opts?.page ?? 1)
  const pageSize = Math.min(50, Math.max(1, opts?.pageSize ?? 20))
  const where = opts?.category ? { category: opts.category } : {}
  const [items, total] = await Promise.all([
    db.massMessage.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { sender: { select: { id: true, name: true } } },
    }),
    db.massMessage.count({ where }),
  ])
  return { items: items.map((m) => ({ ...m, channels: safeParseChannels(m.channels), targetData: safeParseObject(m.targetData) })), total, page, pageSize }
}

function safeParseChannels(json: string): MassChannel[] {
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return ['IN_APP']
    return parsed.filter((c): c is MassChannel => (MASS_CHANNELS as readonly string[]).includes(String(c)))
  } catch {
    return ['IN_APP']
  }
}

function safeParseObject(json: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(json)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
