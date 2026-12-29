/**
 * Tags / labels (Phase 2 §3.7) — palette par défaut + unicité (clientId, tag).
 * Renommage/suppression globaux : toutes les ClientTag sont propagées (interdit 24).
 */
import { db } from '@/lib/db'

export const DEFAULT_TAGS: { tag: string; color: string }[] = [
  { tag: 'VIP', color: '#FFB020' },
  { tag: 'Importateur', color: '#0B5FFF' },
  { tag: 'Exportateur', color: '#00D4AA' },
  { tag: 'Mauvais payeur', color: '#E5484D' },
  { tag: 'Prospect chaud', color: '#FF6B35' },
  { tag: 'Inactif', color: '#94A3B8' },
]

export const TAG_PALETTE = [
  '#0B5FFF', '#FFB020', '#00D4AA', '#E5484D', '#FF6B35', '#94A3B8', '#7C3AED', '#0EA5E9',
]

export function normalizeTag(t: string): string {
  return t.trim().replace(/\s+/g, ' ')
}

/** Ajoute un tag à un client (idempotent si déjà présent). */
export async function addTagToClient(clientId: string, tag: string, color: string, userId: string) {
  const clean = normalizeTag(tag)
  if (!clean || clean.length > 40) throw new Error('TAG_INVALIDE')
  return db.clientTag.upsert({
    where: { clientId_tag: { clientId, tag: clean } },
    update: { color },
    create: { clientId, tag: clean, color, createdBy: userId },
  })
}

/** Liste globale des tags + count d'utilisation. */
export async function listGlobalTags() {
  const rows = await db.clientTag.groupBy({
    by: ['tag', 'color'],
    _count: { _all: true },
    orderBy: { _count: { tag: 'desc' } },
  })
  return rows.map((r) => ({ tag: r.tag, color: r.color, count: r._count._all }))
}

/** Renomme un tag partout (interdit 24 : cohérence globale obligatoire). */
export async function renameTagEverywhere(oldTag: string, newTagRaw: string, color?: string) {
  const newTag = normalizeTag(newTagRaw)
  if (!newTag || newTag.length > 40) throw new Error('TAG_INVALIDE')
  const affected = await db.clientTag.findMany({ where: { tag: oldTag }, select: { id: true, clientId: true } })
  // Déduplique : si le client a déjà `newTag`, l'occurrence `oldTag` est supprimée.
  let removed = 0
  for (const row of affected) {
    const dup = await db.clientTag.findFirst({ where: { clientId: row.clientId, tag: newTag, id: { not: row.id } } })
    if (dup) {
      await db.clientTag.delete({ where: { id: row.id } })
      removed++
    }
  }
  const updated = await db.clientTag.updateMany({
    where: { tag: oldTag },
    data: { tag: newTag, ...(color ? { color } : {}) },
  })
  return { updated: updated.count, removedDuplicates: removed }
}

/** Suppression globale (soft) : les occurrences deviennent "[tag] (supprimé)". */
export async function deleteTagEverywhere(tag: string) {
  const updated = await db.clientTag.updateMany({
    where: { tag },
    data: { tag: `${tag} (supprimé)`, color: '#94A3B8' },
  })
  return { updated: updated.count }
}
