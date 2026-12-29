/**
 * Notes internes CRM (Phase 2 §3.6) — tri : épinglées d'abord, puis createdAt DESC.
 * Types : NOTE | CALL | EMAIL | MEETING | OTHER. Suppression = soft (archivedAt).
 * Phase 8G-3 (D-P8G-3) : le select inclut le compteur de commentaires actifs
 * (archivedAt null) exposé au client sous `commentCount` (badge NoteCard).
 */
import { db } from '@/lib/db'

export const NOTE_TYPES = ['NOTE', 'CALL', 'EMAIL', 'MEETING', 'OTHER'] as const
export type NoteType = (typeof NOTE_TYPES)[number]

export function isValidNoteType(t: string): t is NoteType {
  return (NOTE_TYPES as readonly string[]).includes(t)
}

/** Liste triée : épinglées d'abord puis date DESC. */
export async function listNotes(clientId: string, page = 1, limit = 20) {
  const [pinned, unpinned] = await Promise.all([
    db.clientNote.findMany({
      where: { clientId, archivedAt: null, pinned: true },
      orderBy: { updatedAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: NOTE_SELECT,
    }),
    db.clientNote.findMany({
      where: { clientId, archivedAt: null, pinned: false },
      orderBy: { createdAt: 'desc' },
      skip: Math.max(0, (page - 1) * limit - 0),
      take: limit,
      select: NOTE_SELECT,
    }),
  ])
  return [...pinned, ...unpinned].map(({ _count, ...note }) => ({
    ...note,
    commentCount: _count.comments,
  }))
}

export const NOTE_SELECT = {
  id: true,
  type: true,
  content: true,
  pinned: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, name: true } },
  // Phase 8G-3 : _count filtré (Prisma ≥ 4.3, supporté sur SQLite)
  _count: { select: { comments: { where: { archivedAt: null } } } },
} as const
