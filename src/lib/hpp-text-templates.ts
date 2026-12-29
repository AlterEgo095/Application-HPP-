/**
 * Phase 8E — templates texte + historique de versions (D-P8E-3, D-P8E-4).
 *
 * - 5 catégories FIXES (CGV / PAYMENT_TERMS / DELIVERY / WARRANTY / LEGAL) —
 *   aucune catégorie libre (interdit 8E).
 * - content HTML sanitizé DOMPurify AVANT stockage (ceinture serveur obligatoire).
 * - TextVersion : chaque save dont le contenu diffère de la dernière version crée
 *   une entrée (numéro croissant par entityType+entityId+field) ; TTL = 10 dernières
 *   versions par entité (purge cron daily) ; restaurer CRÉE une nouvelle version.
 * - Soft-delete uniquement (archivedAt) — jamais de hard delete (interdit global).
 */
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { sanitizeRichText } from '@/lib/hpp-document-templates'

export const TEXT_TEMPLATE_CATEGORIES = ['CGV', 'PAYMENT_TERMS', 'DELIVERY', 'WARRANTY', 'LEGAL'] as const
export type TextTemplateCategory = (typeof TEXT_TEMPLATE_CATEGORIES)[number]

export const TEXT_VERSION_ENTITY_TYPES = ['QUOTE', 'INVOICE', 'ORDER', 'CLIENT_NOTE'] as const
export type TextVersionEntityType = (typeof TEXT_VERSION_ENTITY_TYPES)[number]

export const TEXT_VERSION_FIELDS = ['notesPublic', 'notesInternal', 'content'] as const
export type TextVersionField = (typeof TEXT_VERSION_FIELDS)[number]

export const TEXT_VERSION_TTL = 10 // D-P8E-4 : 10 dernières versions par entité+champ
export const TEXT_CONTENT_MAX = 4000 // cap contenu (B-9 : notesPublic 4000)

export function isTextTemplateCategory(c: string): c is TextTemplateCategory {
  return (TEXT_TEMPLATE_CATEGORIES as readonly string[]).includes(c)
}

export function isTextVersionEntityType(t: string): t is TextVersionEntityType {
  return (TEXT_VERSION_ENTITY_TYPES as readonly string[]).includes(t)
}

export function isTextVersionField(f: string): f is TextVersionField {
  return (TEXT_VERSION_FIELDS as readonly string[]).includes(f)
}

// ---------- CRUD TextTemplate ----------

export interface TextTemplateInput {
  name: string
  category: string
  content: string
  isDefault?: boolean
}

function assertCategory(category: string): asserts category is TextTemplateCategory {
  if (!isTextTemplateCategory(category)) {
    throw new HttpError(400, 'CATEGORY_INVALID', `Catégorie invalide — autorisées : ${TEXT_TEMPLATE_CATEGORIES.join(', ')}`)
  }
}

export async function listTextTemplates(category?: string | null, includeArchived = false) {
  if (category && !isTextTemplateCategory(category)) {
    throw new HttpError(400, 'CATEGORY_INVALID', `Catégorie invalide — autorisées : ${TEXT_TEMPLATE_CATEGORIES.join(', ')}`)
  }
  return db.textTemplate.findMany({
    where: {
      ...(category ? { category } : {}),
      ...(includeArchived ? {} : { archivedAt: null }),
    },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    take: 200,
  })
}

export async function getTextTemplate(id: string) {
  const tpl = await db.textTemplate.findUnique({ where: { id } })
  if (!tpl || tpl.archivedAt) throw new HttpError(404, 'TEMPLATE_NOT_FOUND', 'Template texte introuvable')
  return tpl
}

export async function createTextTemplate(input: TextTemplateInput, actor: { sub: string; role: string }) {
  assertCategory(input.category)
  const name = input.name.trim().slice(0, 120)
  if (!name) throw new HttpError(400, 'NAME_REQUIRED', 'Nom du template requis')
  // Ceinture serveur : DOMPurify AVANT stockage (règle absolue 8E §7)
  const content = sanitizeRichText(input.content).slice(0, TEXT_CONTENT_MAX)
  if (!content) throw new HttpError(400, 'CONTENT_REQUIRED', 'Contenu du template requis')
  const tpl = await db.$transaction(async (tx) => {
    // isDefault unique par catégorie : rétrograde l'ancien défaut
    if (input.isDefault) {
      await tx.textTemplate.updateMany({
        where: { category: input.category, isDefault: true, archivedAt: null },
        data: { isDefault: false },
      })
    }
    return tx.textTemplate.create({
      data: { name, category: input.category, content, isDefault: input.isDefault ?? false, createdBy: actor.sub },
    })
  })
  await writeAuditLog({
    actorId: actor.sub, actorRole: actor.role, action: 'TEXT_TEMPLATE_CREATED',
    entity: 'TextTemplate', entityId: tpl.id, meta: { name, category: tpl.category, contentLength: content.length, isDefault: tpl.isDefault },
  })
  return tpl
}

export async function updateTextTemplate(id: string, patch: Partial<TextTemplateInput>, actor: { sub: string; role: string }) {
  const existing = await db.textTemplate.findUnique({ where: { id } })
  if (!existing || existing.archivedAt) throw new HttpError(404, 'TEMPLATE_NOT_FOUND', 'Template texte introuvable')
  if (patch.category !== undefined) assertCategory(patch.category)
  const data: { name?: string; category?: string; content?: string; isDefault?: boolean } = {}
  if (patch.name !== undefined) {
    const name = patch.name.trim().slice(0, 120)
    if (!name) throw new HttpError(400, 'NAME_REQUIRED', 'Nom du template requis')
    data.name = name
  }
  if (patch.content !== undefined) {
    const content = sanitizeRichText(patch.content).slice(0, TEXT_CONTENT_MAX)
    if (!content) throw new HttpError(400, 'CONTENT_REQUIRED', 'Contenu du template requis')
    data.content = content
  }
  if (patch.isDefault !== undefined) data.isDefault = patch.isDefault
  if (patch.category !== undefined && patch.category !== existing.category) {
    data.category = patch.category
    // le template quitte sa catégorie : il ne peut plus être défaut de l'ancienne
    data.isDefault = false
  }
  const tpl = await db.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.textTemplate.updateMany({
        where: { category: data.category ?? existing.category, isDefault: true, archivedAt: null, id: { not: id } },
        data: { isDefault: false },
      })
    }
    return tx.textTemplate.update({ where: { id }, data })
  })
  await writeAuditLog({
    actorId: actor.sub, actorRole: actor.role, action: 'TEXT_TEMPLATE_UPDATED',
    entity: 'TextTemplate', entityId: tpl.id, meta: { fields: Object.keys(data) },
  })
  return tpl
}

/** Soft-delete (archived) — jamais de hard delete. */
export async function archiveTextTemplate(id: string, actor: { sub: string; role: string }) {
  const existing = await db.textTemplate.findUnique({ where: { id } })
  if (!existing || existing.archivedAt) throw new HttpError(404, 'TEMPLATE_NOT_FOUND', 'Template texte introuvable')
  const tpl = await db.textTemplate.update({ where: { id }, data: { archivedAt: new Date(), isDefault: false } })
  await writeAuditLog({
    actorId: actor.sub, actorRole: actor.role, action: 'TEXT_TEMPLATE_ARCHIVED',
    entity: 'TextTemplate', entityId: tpl.id, meta: { name: tpl.name, category: tpl.category },
  })
  return tpl
}

// ---------- Historique de versions (TextVersion) ----------

/**
 * Enregistre une version SI le contenu diffère de la dernière version connue.
 * Retourne la version créée (ou null si identique). Numérotation croissante
 * par (entityType, entityId, field) — restaurer crée une NOUVELLE version.
 * Le contenu est déjà sanitizé par l'appelant ; cap de sécurité ici aussi.
 */
export async function recordTextVersion(input: {
  entityType: string
  entityId: string
  field: string
  content: string
  createdBy: string
}): Promise<{ version: number } | null> {
  if (!isTextVersionEntityType(input.entityType)) {
    throw new HttpError(400, 'ENTITY_TYPE_INVALID', `entityType invalide — autorisés : ${TEXT_VERSION_ENTITY_TYPES.join(', ')}`)
  }
  if (!isTextVersionField(input.field)) {
    throw new HttpError(400, 'FIELD_INVALID', `field invalide — autorisés : ${TEXT_VERSION_FIELDS.join(', ')}`)
  }
  const content = String(input.content ?? '').slice(0, TEXT_CONTENT_MAX)
  const last = await db.textVersion.findFirst({
    where: { entityType: input.entityType, entityId: input.entityId, field: input.field },
    orderBy: { version: 'desc' },
    select: { version: true, content: true },
  })
  if (last && last.content === content) return null // inchangé → pas de version
  const nextVersion = (last?.version ?? 0) + 1
  const created = await db.textVersion.create({
    data: {
      entityType: input.entityType,
      entityId: input.entityId,
      field: input.field,
      content,
      version: nextVersion,
      createdBy: input.createdBy,
    },
    select: { version: true },
  })
  // TTL D-P8E-4 : garder les 10 dernières versions de cette clé
  const stale = await db.textVersion.findMany({
    where: { entityType: input.entityType, entityId: input.entityId, field: input.field },
    orderBy: { version: 'desc' },
    skip: TEXT_VERSION_TTL,
    select: { id: true },
  })
  if (stale.length > 0) {
    await db.textVersion.deleteMany({ where: { id: { in: stale.map((v) => v.id) } } })
  }
  return created
}

/** Les 10 dernières versions d'un champ d'entité (desc). */
export async function listTextVersions(entityType: string, entityId: string, field?: string | null, limit = TEXT_VERSION_TTL) {
  if (!isTextVersionEntityType(entityType)) {
    throw new HttpError(400, 'ENTITY_TYPE_INVALID', `entityType invalide — autorisés : ${TEXT_VERSION_ENTITY_TYPES.join(', ')}`)
  }
  if (field && !isTextVersionField(field)) {
    throw new HttpError(400, 'FIELD_INVALID', `field invalide — autorisés : ${TEXT_VERSION_FIELDS.join(', ')}`)
  }
  return db.textVersion.findMany({
    where: {
      entityType,
      entityId,
      ...(field ? { field } : {}),
    },
    orderBy: { version: 'desc' },
    take: Math.min(Math.max(1, limit), TEXT_VERSION_TTL),
  })
}

/**
 * Restaure une version : écrit `content` comme NOUVELLE version (jamais de
 * réécriture d'historique) et retourne le contenu à réappliquer sur l'entité
 * par l'appelant (le stockage de l'entité reste du ressort de son service).
 */
export async function restoreTextVersion(
  entityType: string,
  entityId: string,
  field: string,
  version: number,
  actor: { sub: string; role: string },
) {
  const target = await db.textVersion.findFirst({
    where: { entityType, entityId, field, version },
  })
  if (!target) throw new HttpError(404, 'VERSION_NOT_FOUND', 'Version introuvable')
  const created = await recordTextVersion({
    entityType, entityId, field, content: target.content, createdBy: actor.sub,
  })
  await writeAuditLog({
    actorId: actor.sub, actorRole: actor.role, action: 'TEXT_VERSION_RESTORED',
    entity: entityType === 'CLIENT_NOTE' ? 'ClientNote' : entityType, entityId,
    meta: { field, fromVersion: version, newVersion: created?.version ?? null, contentLength: target.content.length },
  })
  return { content: target.content, newVersion: created?.version ?? null }
}

/**
 * Purge TTL (cron daily) — garde les 10 dernières versions par clé
 * (entityType, entityId, field). Idempotent ; compte les entrées supprimées.
 */
export async function purgeOldTextVersions(): Promise<number> {
  const keys = await db.textVersion.findMany({
    distinct: ['entityType', 'entityId', 'field'],
    select: { entityType: true, entityId: true, field: true },
  })
  let deleted = 0
  for (const key of keys) {
    const stale = await db.textVersion.findMany({
      where: { entityType: key.entityType, entityId: key.entityId, field: key.field },
      orderBy: { version: 'desc' },
      skip: TEXT_VERSION_TTL,
      select: { id: true },
    })
    if (stale.length > 0) {
      const res = await db.textVersion.deleteMany({ where: { id: { in: stale.map((v) => v.id) } } })
      deleted += res.count
    }
  }
  if (deleted > 0) console.log(`[text-versions] purge TTL : ${deleted} version(s) supprimée(s)`)
  return deleted
}
