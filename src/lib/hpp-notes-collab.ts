/**
 * Phase 8G-3 (D-P8G-3 / D-P8G-4=A) — Notes collaboratives : fil de commentaires
 * sur une ClientNote + réactions emoji (5 emojis fixes) + mentions @staff.
 *
 * Sécurité (§7 8G) :
 * - Contenu SANITIZÉ côté serveur (isomorphic-dompurify, profil TEXTE : tout
 *   balisage HTML est retiré, le texte brut est conservé) puis stocké en TEXT —
 *   l'UI le rend en texte (échappement React), jamais comme du HTML.
 * - Mentions @[userId] / @email résolues côté serveur uniquement contre des
 *   users STAFF actifs — inconnu → warning, jamais d'exception.
 * - Édition : auteur only, fenêtre 5 minutes. Suppression : auteur ou ADMIN,
 *   soft-delete (archivedAt) — jamais de hard delete.
 * - Réactions : upsert idempotent sur unique (commentId, emoji, userId).
 * - Audit NOTE_COMMENT / NOTE_MENTION / NOTE_COMMENT_EDIT / NOTE_COMMENT_DELETE /
 *   NOTE_REACTION — METADATA ONLY (jamais le contenu du commentaire).
 */
import DOMPurify from 'isomorphic-dompurify'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { notifySafe } from '@/lib/hpp-notify'
import { NOTE_EMOJIS, isNoteEmoji } from '@/lib/hpp-note-emojis'

export { NOTE_EMOJIS }

/** Fenêtre d'édition d'un commentaire par son auteur (5 minutes). */
export const EDIT_WINDOW_MS = 5 * 60 * 1000
export const MAX_COMMENT_LENGTH = 2000

// ---------- Sanitize (profil TEXTE) ----------

/** Décode les entités HTML résiduelles pour stocker du TEXTE pur (rendu React). */
function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

/**
 * Sanitize le contenu d'un commentaire : strip de TOUT le HTML (DOMPurify,
 * aucune balise autorisée — le texte brut est gardé), décodage des entités,
 * trim. Le résultat est du texte pur : sûr à stocker et à rendre en texte.
 */
export function sanitizeCommentContent(raw: string): string {
  const stripped = DOMPurify.sanitize(raw, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })
  return decodeEntities(stripped).trim()
}

// ---------- Mentions ----------

export interface ParsedMentions {
  userIds: string[]
  warnings: string[]
}

const MENTION_BRACKET_RE = /@\[([A-Za-z0-9]{6,64})\]/g
const MENTION_EMAIL_RE = /@([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi

/**
 * Résout les mentions d'un contenu : `@[userId]` (cuid entre crochets, format
 * inséré par l'UI) ET `@email` (pattern email insensible à la casse). Chaque
 * token est résolu contre db.user (id ou email, actif uniquement) ; les tokens
 * inconnus produisent des warnings — la fonction ne lève JAMAIS d'exception.
 * Retourne des userIds dédupliqués.
 */
export async function parseMentions(content: string): Promise<ParsedMentions> {
  const userIds = new Set<string>()
  const warnings = new Set<string>()
  const bracketIds: string[] = []
  const emails: string[] = []

  for (const m of content.matchAll(MENTION_BRACKET_RE)) bracketIds.push(m[1])
  for (const m of content.matchAll(MENTION_EMAIL_RE)) emails.push(m[1])

  if (bracketIds.length > 0) {
    const rows = await db.user.findMany({
      where: { id: { in: bracketIds }, isActive: true },
      select: { id: true },
    })
    for (const r of rows) userIds.add(r.id)
    const found = new Set(rows.map((r) => r.id))
    for (const id of new Set(bracketIds)) {
      if (!found.has(id)) warnings.add(`@[${id}]`)
    }
  }

  if (emails.length > 0) {
    // Convention plateforme : emails stockés en lowercase (staff/login normalize)
    const rows = await db.user.findMany({
      where: { email: { in: emails.map((e) => e.toLowerCase()) }, isActive: true },
      select: { id: true, email: true },
    })
    // Comparaison finale insensible à la casse, côté applicatif
    const byLower = new Map(rows.map((r) => [r.email.toLowerCase(), r.id]))
    for (const raw of new Set(emails)) {
      const id = byLower.get(raw.toLowerCase())
      if (id) userIds.add(id)
      else warnings.add(`@${raw}`)
    }
  }

  return { userIds: [...userIds], warnings: [...warnings] }
}

// ---------- Création ----------

export interface CreateCommentInput {
  noteId: string
  authorId: string
  authorRole: string
  content: string
}

/** Crée un commentaire (contenu sanitizé) + notifications de mention + audit. */
export async function createComment(input: CreateCommentInput) {
  const note = await db.clientNote.findUnique({ where: { id: input.noteId }, select: { id: true, archivedAt: true } })
  if (!note || note.archivedAt) throw new HttpError(404, 'NOTE_NOT_FOUND', 'Note introuvable')

  const content = sanitizeCommentContent(input.content)
  if (content.length < 1) throw new HttpError(400, 'EMPTY_COMMENT', 'Le commentaire ne peut pas être vide')
  if (content.length > MAX_COMMENT_LENGTH) {
    throw new HttpError(400, 'COMMENT_TOO_LONG', `Le commentaire dépasse ${MAX_COMMENT_LENGTH} caractères`)
  }

  const comment = await db.noteComment.create({
    data: { noteId: input.noteId, authorId: input.authorId, content },
  })

  const mentions = await parseMentions(content)
  const mentioned = mentions.userIds.filter((id) => id !== input.authorId)
  for (const userId of mentioned) {
    // Fire-and-forget : un échec de notification ne bloque JAMAIS la publication
    await notifySafe({
      userId,
      type: 'NOTE_MENTION',
      title: 'Vous avez été mentionné',
      body: 'Vous avez été mentionné dans un commentaire sur une note client HPP.',
      meta: { noteId: input.noteId, commentId: comment.id },
    })
  }

  await writeAuditLog({
    actorId: input.authorId,
    actorRole: input.authorRole,
    action: 'NOTE_COMMENT',
    entity: 'NoteComment',
    entityId: comment.id,
    meta: { noteId: input.noteId, mentionCount: mentioned.length },
  })
  if (mentioned.length > 0) {
    await writeAuditLog({
      actorId: input.authorId,
      actorRole: input.authorRole,
      action: 'NOTE_MENTION',
      entity: 'NoteComment',
      entityId: comment.id,
      meta: { noteId: input.noteId, mentionCount: mentioned.length },
    })
  }

  return comment
}

// ---------- Lecture ----------

export interface ReactionGroup {
  emoji: string
  count: number
  mine: boolean
  /** Noms des réacteurs (max 3) pour le title/aria des boutons. */
  users: string[]
}

export interface CommentItem {
  id: string
  content: string
  createdAt: Date
  updatedAt: Date
  author: { id: string; name: string; role: string }
  reactions: ReactionGroup[]
  canEdit: boolean
  canDelete: boolean
}

export interface CommentList {
  items: CommentItem[]
  total: number
}

/** Liste le fil (createdAt asc) avec réactions groupées + droits d'action. */
export async function listComments(noteId: string, viewerId: string, viewerRole: string): Promise<CommentList> {
  const note = await db.clientNote.findUnique({ where: { id: noteId }, select: { id: true, archivedAt: true } })
  if (!note || note.archivedAt) throw new HttpError(404, 'NOTE_NOT_FOUND', 'Note introuvable')

  const rows = await db.noteComment.findMany({
    where: { noteId, archivedAt: null },
    orderBy: { createdAt: 'asc' },
    include: {
      author: { select: { id: true, name: true, role: true } },
      reactions: { include: { user: { select: { name: true } } } },
    },
  })

  const now = Date.now()
  const items: CommentItem[] = rows.map((c) => {
    const byEmoji = new Map<string, { count: number; mine: boolean; users: string[] }>()
    for (const r of c.reactions) {
      const g = byEmoji.get(r.emoji) ?? { count: 0, mine: false, users: [] }
      g.count += 1
      if (r.userId === viewerId) g.mine = true
      if (g.users.length < 3 && !g.users.includes(r.user.name)) g.users.push(r.user.name)
      byEmoji.set(r.emoji, g)
    }
    const reactions: ReactionGroup[] = NOTE_EMOJIS.filter((e) => byEmoji.has(e)).map((emoji) => {
      const g = byEmoji.get(emoji)!
      return { emoji, count: g.count, mine: g.mine, users: g.users }
    })
    return {
      id: c.id,
      content: c.content,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      author: c.author,
      reactions,
      canEdit: c.authorId === viewerId && now - c.createdAt.getTime() < EDIT_WINDOW_MS,
      canDelete: c.authorId === viewerId || viewerRole === 'ADMIN',
    }
  })

  return { items, total: items.length }
}

/** Nombre de commentaires actifs d'une note (badge NoteCard). */
export async function countComments(noteId: string): Promise<number> {
  return db.noteComment.count({ where: { noteId, archivedAt: null } })
}

// ---------- Édition / suppression ----------

export interface EditCommentInput {
  commentId: string
  userId: string
  content: string
}

/** Édition : auteur only, fenêtre 5 min, contenu re-sanitizé + mentions re-parsées. */
export async function editComment(input: EditCommentInput) {
  const comment = await db.noteComment.findUnique({ where: { id: input.commentId } })
  if (!comment) throw new HttpError(404, 'COMMENT_NOT_FOUND', 'Commentaire introuvable')
  if (comment.archivedAt) throw new HttpError(400, 'ARCHIVED', 'Commentaire archivé')
  if (comment.authorId !== input.userId) throw new HttpError(403, 'NOT_AUTHOR', 'Seul l’auteur peut modifier ce commentaire')
  if (Date.now() - comment.createdAt.getTime() >= EDIT_WINDOW_MS) {
    throw new HttpError(400, 'EDIT_WINDOW_CLOSED', 'La fenêtre d’édition de 5 minutes est expirée')
  }

  const content = sanitizeCommentContent(input.content)
  if (content.length < 1) throw new HttpError(400, 'EMPTY_COMMENT', 'Le commentaire ne peut pas être vide')
  if (content.length > MAX_COMMENT_LENGTH) {
    throw new HttpError(400, 'COMMENT_TOO_LONG', `Le commentaire dépasse ${MAX_COMMENT_LENGTH} caractères`)
  }

  const updated = await db.noteComment.update({ where: { id: comment.id }, data: { content } })

  const mentions = await parseMentions(content)
  await writeAuditLog({
    actorId: input.userId,
    action: 'NOTE_COMMENT_EDIT',
    entity: 'NoteComment',
    entityId: comment.id,
    meta: { noteId: comment.noteId, mentionCount: mentions.userIds.length },
  })
  return updated
}

export interface DeleteCommentInput {
  commentId: string
  userId: string
  role: string
}

/** Suppression SOFT (archivedAt) — auteur ou ADMIN. Idempotent si déjà archivé. */
export async function deleteComment(input: DeleteCommentInput) {
  const comment = await db.noteComment.findUnique({ where: { id: input.commentId } })
  if (!comment) throw new HttpError(404, 'COMMENT_NOT_FOUND', 'Commentaire introuvable')
  if (comment.authorId !== input.userId && input.role !== 'ADMIN') {
    throw new HttpError(403, 'FORBIDDEN', 'Seul l’auteur ou un ADMIN peut supprimer ce commentaire')
  }
  if (comment.archivedAt) return comment // déjà soft-deleted — idempotent

  const archived = await db.noteComment.update({
    where: { id: comment.id },
    data: { archivedAt: new Date() },
  })
  await writeAuditLog({
    actorId: input.userId,
    actorRole: input.role,
    action: 'NOTE_COMMENT_DELETE',
    entity: 'NoteComment',
    entityId: comment.id,
    meta: { noteId: comment.noteId },
  })
  return archived
}

// ---------- Réactions ----------

export interface AddReactionResult {
  reaction: { id: string; commentId: string; emoji: string; userId: string }
  reactions: ReactionGroup[]
  created: boolean
}

/**
 * Réaction emoji idempotente (unique commentId+emoji+userId = upsert).
 * Audit NOTE_REACTION UNIQUEMENT à la création (pas si la réaction existait).
 */
export async function addReaction(
  commentId: string,
  emoji: string,
  userId: string,
  role: string,
): Promise<AddReactionResult> {
  if (!isNoteEmoji(emoji)) throw new HttpError(400, 'INVALID_EMOJI', 'Emoji de réaction invalide')
  const comment = await db.noteComment.findUnique({ where: { id: commentId }, select: { id: true, noteId: true, archivedAt: true } })
  if (!comment || comment.archivedAt) throw new HttpError(404, 'COMMENT_NOT_FOUND', 'Commentaire introuvable')

  const where = { commentId_emoji_userId: { commentId, emoji, userId } }
  const existing = await db.noteReaction.findUnique({ where })
  const reaction = await db.noteReaction.upsert({
    where,
    create: { commentId, emoji, userId },
    update: {},
  })
  if (!existing) {
    await writeAuditLog({
      actorId: userId,
      actorRole: role,
      action: 'NOTE_REACTION',
      entity: 'NoteReaction',
      entityId: reaction.id,
      meta: { commentId, emoji },
    })
  }
  const list = await listComments(comment.noteId, userId, role)
  const reactions = list.items.find((c) => c.id === commentId)?.reactions ?? []
  return { reaction, reactions, created: !existing }
}

/** Retire la réaction (deleteMany idempotent) — retourne le nombre supprimé. */
export async function removeReaction(commentId: string, emoji: string, userId: string): Promise<number> {
  if (!isNoteEmoji(emoji)) throw new HttpError(400, 'INVALID_EMOJI', 'Emoji de réaction invalide')
  const res = await db.noteReaction.deleteMany({ where: { commentId, emoji, userId } })
  return res.count
}
