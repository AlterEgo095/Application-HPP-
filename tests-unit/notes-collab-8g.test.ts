/**
 * Tests notes collaboratives Phase 8G (D-P8G-3 / D-P8G-4=A) :
 * - fil de commentaires (création sanitizée, liste asc, soft delete, édition 5 min)
 * - réactions emoji (whitelist 5 emojis, upsert idempotent sur unique
 *   (commentId, emoji, userId), toggle via removeReaction)
 * - triggers note_8g : INSERT/UPDATE NoteComment → Client.lastActivityAt touché
 * - RBAC : le fil est staff-only (garde withGestion des routes) — client interdit
 * - audit NOTE_COMMENT / NOTE_REACTION / NOTE_MENTION — METADATA ONLY (jamais le contenu)
 *
 * DB : test-custom.db dédiée. next/headers mocké (jar contrôlable — RBAC).
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const store = new Map<string, { value: string; options?: Record<string, unknown> }>()
  return {
    store,
    get: (name: string) => {
      const hit = store.get(name)
      return hit ? { name, value: hit.value } : undefined
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      store.set(name, { value, options })
    },
    clear: () => store.clear(),
  }
})

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: h.get, set: h.set }),
}))

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  addReaction,
  countComments,
  createComment,
  deleteComment,
  EDIT_WINDOW_MS,
  editComment,
  listComments,
  MAX_COMMENT_LENGTH,
  parseMentions,
  removeReaction,
  sanitizeCommentContent,
} from '@/lib/hpp-notes-collab'
import { NOTE_EMOJIS, isNoteEmoji } from '@/lib/hpp-note-emojis'
import { HttpError } from '@/lib/hpp-errors'
import { GESTION_COOKIE, signAccessToken } from '@/lib/hpp-auth'
import { withGestion } from '@/lib/hpp-rbac'

beforeEach(async () => {
  // FK : réactions → commentaires → notes/users (RESTRICT sur userId/authorId)
  await db.noteReaction.deleteMany()
  await db.noteComment.deleteMany()
  await cleanupDb()
})

afterAll(async () => {
  await db.$disconnect()
})

// ---------- Helpers ----------

let seq = 0

async function mkStaff(role: string, tag: string) {
  seq++
  return db.user.create({
    // Convention plateforme : emails stockés en lowercase (parseMentions résout en lowercase)
    data: { email: `8g-${tag}-${seq}@test.hpp`.toLowerCase(), passwordHash: 'x', name: `Staff ${tag}`, role },
  })
}

async function mkClient(tag: string) {
  seq++
  return db.client.create({ data: { name: `Client ${tag}`, email: `8g-client-${tag}-${seq}@n.cd`.toLowerCase(), status: 'ACTIVE' } })
}

async function mkNote(clientId: string, authorId: string) {
  return db.clientNote.create({ data: { clientId, authorId, type: 'NOTE', content: 'note 8G de test' } })
}

/** Lecture DIRECTE (db brute) du lastActivityAt du client — la valeur peut être un entier ms écrit par trigger. */
async function readLastActivityAt(clientId: string): Promise<Date | null> {
  const rows: { lastActivityAt: unknown }[] = await db.$queryRawUnsafe(
    'SELECT "lastActivityAt" FROM "Client" WHERE "id" = ?',
    clientId,
  )
  const v = rows[0]?.lastActivityAt
  if (v == null) return null
  if (v instanceof Date) return v
  if (typeof v === 'number') return new Date(v)
  if (typeof v === 'bigint') return new Date(Number(v))
  return new Date(String(v))
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function expectHttpError(p: Promise<unknown>, status: number, code: string) {
  try {
    await p
    expect.unreachable(`attendait HttpError ${status} ${code}`)
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError)
    expect((e as HttpError).status).toBe(status)
    expect((e as HttpError).code).toBe(code)
  }
}

// ---------- Commentaires ----------

describe('hpp-notes-collab — commentaires', () => {
  it('createComment : crée un commentaire sur une note existante, auteur tracé', async () => {
    const staff = await mkStaff('COMMERCIAL', 'create')
    const c = await mkClient('create')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'Premier commentaire' })
    expect(comment.noteId).toBe(note.id)
    expect(comment.authorId).toBe(staff.id)
    expect(comment.content).toBe('Premier commentaire')
    expect(comment.archivedAt).toBeNull()
    expect(await db.noteComment.count({ where: { noteId: note.id } })).toBe(1)
  })

  it('sanitizeCommentContent : strip TOUT le HTML (texte brut conservé, entités décodées)', () => {
    expect(sanitizeCommentContent('<b>Salut</b> <em>mono</em>')).toBe('Salut mono')
    expect(sanitizeCommentContent('<script>alert(1)</script>ok')).toBe('ok')
    expect(sanitizeCommentContent('a &amp; b')).toBe('a & b')
    expect(sanitizeCommentContent('<b></b>')).toBe('')
    expect(MAX_COMMENT_LENGTH).toBe(2000)
  })

  it('createComment : contenu vide (espaces ou balises pures) → 400 EMPTY_COMMENT', async () => {
    const staff = await mkStaff('COMMERCIAL', 'empty')
    const c = await mkClient('empty')
    const note = await mkNote(c.id, staff.id)
    await expectHttpError(createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: '   ' }), 400, 'EMPTY_COMMENT')
    await expectHttpError(createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: '<b></b>' }), 400, 'EMPTY_COMMENT')
  })

  it('createComment : note inexistante ou archivée → 404 NOTE_NOT_FOUND', async () => {
    const staff = await mkStaff('COMMERCIAL', 'nf')
    await expectHttpError(createComment({ noteId: 'note-inexistante', authorId: staff.id, authorRole: 'COMMERCIAL', content: 'x' }), 404, 'NOTE_NOT_FOUND')
    const c = await mkClient('nf')
    const note = await mkNote(c.id, staff.id)
    await db.clientNote.update({ where: { id: note.id }, data: { archivedAt: new Date() } })
    await expectHttpError(createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'x' }), 404, 'NOTE_NOT_FOUND')
  })

  it('listComments : fil chronologique asc, auteur tracé, total cohérent', async () => {
    const staff = await mkStaff('COMMERCIAL', 'list')
    const c = await mkClient('list')
    const note = await mkNote(c.id, staff.id)
    const old = new Date(2026, 0, 1, 9, 0)
    const recent = new Date(2026, 0, 2, 9, 0)
    await db.noteComment.create({ data: { noteId: note.id, authorId: staff.id, content: 'ancien', createdAt: old, updatedAt: old } })
    await db.noteComment.create({ data: { noteId: note.id, authorId: staff.id, content: 'récent', createdAt: recent, updatedAt: recent } })
    const list = await listComments(note.id, staff.id, 'COMMERCIAL')
    expect(list.total).toBe(2)
    expect(list.items.map((i) => i.content)).toEqual(['ancien', 'récent'])
    expect(list.items[0].createdAt.getTime()).toBeLessThanOrEqual(list.items[1].createdAt.getTime())
    expect(list.items[0].author).toEqual({ id: staff.id, name: `Staff list`, role: 'COMMERCIAL' })
  })

  it('listComments : canEdit (auteur, fenêtre 5 min) ; canDelete (auteur ou ADMIN)', async () => {
    const author = await mkStaff('COMMERCIAL', 'author')
    const other = await mkStaff('OPERATIONS', 'other')
    const admin = await mkStaff('ADMIN', 'admin')
    const c = await mkClient('rights')
    const note = await mkNote(c.id, author.id)
    await createComment({ noteId: note.id, authorId: author.id, authorRole: 'COMMERCIAL', content: 'droits' })
    expect(EDIT_WINDOW_MS).toBe(5 * 60 * 1000)
    const asAuthor = await listComments(note.id, author.id, 'COMMERCIAL')
    expect(asAuthor.items[0].canEdit).toBe(true)
    expect(asAuthor.items[0].canDelete).toBe(true)
    const asOther = await listComments(note.id, other.id, 'OPERATIONS')
    expect(asOther.items[0].canEdit).toBe(false)
    expect(asOther.items[0].canDelete).toBe(false)
    const asAdmin = await listComments(note.id, admin.id, 'ADMIN')
    expect(asAdmin.items[0].canEdit).toBe(false)
    expect(asAdmin.items[0].canDelete).toBe(true)
  })

  it('editComment : auteur dans la fenêtre 5 min modifie ; non-auteur → 403 NOT_AUTHOR', async () => {
    const author = await mkStaff('COMMERCIAL', 'edit')
    const other = await mkStaff('COMMERCIAL', 'editother')
    const c = await mkClient('edit')
    const note = await mkNote(c.id, author.id)
    const comment = await createComment({ noteId: note.id, authorId: author.id, authorRole: 'COMMERCIAL', content: 'v1' })
    const updated = await editComment({ commentId: comment.id, userId: author.id, content: 'v2 re-sanitizée' })
    expect(updated.content).toBe('v2 re-sanitizée')
    await expectHttpError(editComment({ commentId: comment.id, userId: other.id, content: 'piratage' }), 403, 'NOT_AUTHOR')
  })
})

// ---------- Suppression (soft delete) ----------

describe('hpp-notes-collab — suppression soft (archivedAt)', () => {
  it('deleteComment : soft-delete — archivedAt renseigné, row conservé, exclu du fil et du compteur', async () => {
    const staff = await mkStaff('COMMERCIAL', 'del')
    const c = await mkClient('del')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'à archiver' })
    const archived = await deleteComment({ commentId: comment.id, userId: staff.id, role: 'COMMERCIAL' })
    expect(archived.archivedAt).not.toBeNull()
    // Pas de hard delete : la row existe toujours
    expect(await db.noteComment.count({ where: { id: comment.id } })).toBe(1)
    expect(await listComments(note.id, staff.id, 'COMMERCIAL')).toMatchObject({ items: [], total: 0 })
    expect(await countComments(note.id)).toBe(0)
  })

  it('deleteComment : ADMIN peut archiver un commentaire d\u2019autrui (audit tracé)', async () => {
    const staff = await mkStaff('COMMERCIAL', 'delA')
    const admin = await mkStaff('ADMIN', 'delAdmin')
    const c = await mkClient('delAdmin')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'modéré par admin' })
    const archived = await deleteComment({ commentId: comment.id, userId: admin.id, role: 'ADMIN' })
    expect(archived.archivedAt).not.toBeNull()
    const audit = await db.auditLog.findFirst({ where: { action: 'NOTE_COMMENT_DELETE', entityId: comment.id } })
    expect(audit?.actorId).toBe(admin.id)
  })

  it('deleteComment : staff non-auteur non-ADMIN → 403 FORBIDDEN ; re-delete idempotent', async () => {
    const staff = await mkStaff('COMMERCIAL', 'delB')
    const other = await mkStaff('OPERATIONS', 'delC')
    const c = await mkClient('delB')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'protégé' })
    await expectHttpError(deleteComment({ commentId: comment.id, userId: other.id, role: 'OPERATIONS' }), 403, 'FORBIDDEN')
    await deleteComment({ commentId: comment.id, userId: staff.id, role: 'COMMERCIAL' })
    const firstArchivedAt = (await db.noteComment.findUnique({ where: { id: comment.id } }))!.archivedAt!
    // Idempotent : déjà archivé → retourne la row, un seul audit NOTE_COMMENT_DELETE
    const again = await deleteComment({ commentId: comment.id, userId: staff.id, role: 'COMMERCIAL' })
    expect(again.archivedAt).not.toBeNull()
    expect((await db.noteComment.findUnique({ where: { id: comment.id } }))!.archivedAt!.getTime()).toBe(firstArchivedAt.getTime())
    expect(await db.auditLog.count({ where: { action: 'NOTE_COMMENT_DELETE', entityId: comment.id } })).toBe(1)
  })
})

// ---------- Réactions emoji ----------

describe('hpp-note-emojis + hpp-notes-collab — réactions', () => {
  it('addReaction : emoji whitelisté → created=true, row en DB, groupe count 1 mine true', async () => {
    // Whitelist : les 5 emojis fixes (D-P8G-4=A), rien d'autre
    expect(NOTE_EMOJIS).toEqual(['👍', '✅', '⚠️', '🔥', '👀'])
    expect(isNoteEmoji('🔥')).toBe(true)
    expect(isNoteEmoji('😀')).toBe(false)
    const staff = await mkStaff('COMMERCIAL', 'react')
    const c = await mkClient('react')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'réagissable' })
    const res = await addReaction(comment.id, '👍', staff.id, 'COMMERCIAL')
    expect(res.created).toBe(true)
    expect(res.reaction).toMatchObject({ commentId: comment.id, emoji: '👍', userId: staff.id })
    expect(await db.noteReaction.count({ where: { commentId: comment.id } })).toBe(1)
    expect(res.reactions).toEqual([{ emoji: '👍', count: 1, mine: true, users: [`Staff react`] }])
  })

  it('addReaction : idempotent (unique commentId+emoji+userId) — 2e appel created=false, un seul row', async () => {
    const staff = await mkStaff('COMMERCIAL', 'react2')
    const c = await mkClient('react2')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'upsert' })
    await addReaction(comment.id, '✅', staff.id, 'COMMERCIAL')
    const second = await addReaction(comment.id, '✅', staff.id, 'COMMERCIAL')
    expect(second.created).toBe(false)
    expect(await db.noteReaction.count({ where: { commentId: comment.id, emoji: '✅', userId: staff.id } })).toBe(1)
    expect(await db.noteReaction.count({ where: { commentId: comment.id } })).toBe(1)
  })

  it('toggle : removeReaction retire la réaction (1 puis 0) — addReaction peut la recréer', async () => {
    const staff = await mkStaff('COMMERCIAL', 'toggle')
    const c = await mkClient('toggle')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'toggle' })
    await addReaction(comment.id, '🔥', staff.id, 'COMMERCIAL')
    expect(await removeReaction(comment.id, '🔥', staff.id)).toBe(1)
    expect(await db.noteReaction.count({ where: { commentId: comment.id } })).toBe(0)
    // Idempotent : rien à retirer → 0
    expect(await removeReaction(comment.id, '🔥', staff.id)).toBe(0)
    // Recréation (toggle complet) → created=true à nouveau
    expect((await addReaction(comment.id, '🔥', staff.id, 'COMMERCIAL')).created).toBe(true)
    expect(await db.noteReaction.count({ where: { commentId: comment.id } })).toBe(1)
  })

  it('addReaction : emoji hors whitelist → 400 INVALID_EMOJI (aucune row écrite)', async () => {
    const staff = await mkStaff('COMMERCIAL', 'invalid')
    const c = await mkClient('invalid')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'sans réaction' })
    await expectHttpError(addReaction(comment.id, '😀', staff.id, 'COMMERCIAL'), 400, 'INVALID_EMOJI')
    await expectHttpError(addReaction(comment.id, '', staff.id, 'COMMERCIAL'), 400, 'INVALID_EMOJI')
    expect(await db.noteReaction.count({ where: { commentId: comment.id } })).toBe(0)
  })

  it('réactions multi-users : count groupé par emoji, mine=false pour un viewer non-réacteur', async () => {
    const staffA = await mkStaff('COMMERCIAL', 'multiA')
    const staffB = await mkStaff('OPERATIONS', 'multiB')
    const admin = await mkStaff('ADMIN', 'multiC')
    const c = await mkClient('multi')
    const note = await mkNote(c.id, staffA.id)
    const comment = await createComment({ noteId: note.id, authorId: staffA.id, authorRole: 'COMMERCIAL', content: 'populaire' })
    await addReaction(comment.id, '👍', staffA.id, 'COMMERCIAL')
    await addReaction(comment.id, '👍', staffB.id, 'OPERATIONS')
    await addReaction(comment.id, '👀', staffB.id, 'OPERATIONS')
    const asA = await listComments(note.id, staffA.id, 'COMMERCIAL')
    const groups = asA.items[0].reactions
    expect(groups).toHaveLength(2) // 👍 et 👀 groupés séparément, ordre NOTE_EMOJIS
    expect(groups[0]).toMatchObject({ emoji: '👍', count: 2, mine: true })
    expect(groups[0].users).toContain(`Staff multiA`)
    expect(groups[0].users).toContain(`Staff multiB`)
    expect(groups[1]).toMatchObject({ emoji: '👀', count: 1, mine: false })
    const asAdmin = await listComments(note.id, admin.id, 'ADMIN')
    expect(asAdmin.items[0].reactions.find((g) => g.emoji === '👍')!.mine).toBe(false)
  })
})

// ---------- Trigger note_8g : Client.lastActivityAt touché ----------

describe('trigger note_8g — Client.lastActivityAt', () => {
  it('note_8g_touch_comment_ins : INSERT d\u2019un commentaire → Client.lastActivityAt rafraîchi (~now)', async () => {
    const staff = await mkStaff('COMMERCIAL', 'trigIns')
    const c = await mkClient('trigIns')
    const note = await mkNote(c.id, staff.id) // la création de note touche déjà lastActivityAt
    const before = await readLastActivityAt(c.id)
    expect(before).not.toBeNull()
    await sleep(60)
    await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'trigger insert' })
    const after = await readLastActivityAt(c.id)
    expect(after).not.toBeNull()
    expect(after!.getTime()).toBeGreaterThan(before!.getTime())
    expect(Date.now() - after!.getTime()).toBeLessThan(5000)
  })

  it('note_8g_touch_comment_upd : UPDATE (édition) d\u2019un commentaire → Client.lastActivityAt re-touché', async () => {
    const staff = await mkStaff('COMMERCIAL', 'trigUpd')
    const c = await mkClient('trigUpd')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'avant édition' })
    const before = await readLastActivityAt(c.id)
    await sleep(60)
    await editComment({ commentId: comment.id, userId: staff.id, content: 'après édition' })
    const after = await readLastActivityAt(c.id)
    expect(after!.getTime()).toBeGreaterThan(before!.getTime())
    expect(Date.now() - after!.getTime()).toBeLessThan(5000)
  })
})

// ---------- RBAC : fil de commentaires staff-only ----------

describe('RBAC — le fil de commentaires est staff-only (garde withGestion des routes)', () => {
  async function loginAs(id: string, role: string, scope: 'GESTION' | 'PORTAIL') {
    const jwt = await signAccessToken({ sub: id, role, clientId: undefined, scope, ver: 0 })
    h.set(GESTION_COOKIE, jwt)
  }

  it('JWT GESTION avec rôle CLIENT → 403 + AuditLog SCOPE_VIOLATION (client interdit)', async () => {
    const clientUser = await mkStaff('CLIENT', 'cliu')
    await loginAs(clientUser.id, 'CLIENT', 'GESTION')
    const g = await withGestion()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(403)
    const audit = await db.auditLog.findFirst({ where: { action: 'SCOPE_VIOLATION', entity: 'GESTION_ACCESS' }, orderBy: { createdAt: 'desc' } })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(clientUser.id)
    h.clear()
  })

  it('les 3 rôles STAFF (ADMIN/COMMERCIAL/OPERATIONS) passent la garde', async () => {
    for (const role of ['ADMIN', 'COMMERCIAL', 'OPERATIONS'] as const) {
      const staff = await mkStaff(role, `guard${role}`)
      await loginAs(staff.id, role, 'GESTION')
      const g = await withGestion()
      expect(g.ok).toBe(true)
      h.clear()
    }
  })
})

// ---------- Audit : metadata only ----------

describe('audit — jamais le contenu ni de PII', () => {
  it('NOTE_COMMENT : meta = noteId + mentionCount, sans le contenu du commentaire', async () => {
    const staff = await mkStaff('COMMERCIAL', 'audit')
    const c = await mkClient('audit')
    const note = await mkNote(c.id, staff.id)
    const secret = 'contenu-secr3t-ÀNEPASLOGGER'
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: secret })
    const audit = await db.auditLog.findFirst({ where: { action: 'NOTE_COMMENT', entity: 'NoteComment', entityId: comment.id } })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(staff.id)
    expect(audit!.actorRole).toBe('COMMERCIAL')
    const meta = JSON.parse(audit!.meta!)
    expect(meta).toEqual({ noteId: note.id, mentionCount: 0 })
    expect(audit!.meta).not.toContain('secr3t')
  })

  it('NOTE_REACTION : écrite à la création uniquement (pas au doublon), meta = commentId + emoji', async () => {
    const staff = await mkStaff('COMMERCIAL', 'auditReact')
    const c = await mkClient('auditReact')
    const note = await mkNote(c.id, staff.id)
    const comment = await createComment({ noteId: note.id, authorId: staff.id, authorRole: 'COMMERCIAL', content: 'audit réaction' })
    await addReaction(comment.id, '✅', staff.id, 'COMMERCIAL')
    await addReaction(comment.id, '✅', staff.id, 'COMMERCIAL') // doublon → pas d'audit
    const audits = await db.auditLog.findMany({ where: { action: 'NOTE_REACTION', entityId: (await db.noteReaction.findFirst({ where: { commentId: comment.id } }))!.id } })
    expect(audits).toHaveLength(1)
    expect(audits[0].actorId).toBe(staff.id)
    const meta = JSON.parse(audits[0].meta!)
    expect(meta).toEqual({ commentId: comment.id, emoji: '✅' })
  })
})

// ---------- Mentions @staff ----------

describe('mentions — résolution serveur staff actif uniquement', () => {
  it('createComment : mention @email d\u2019un staff actif → notification NOTE_MENTION + audits (mentionCount)', async () => {
    const author = await mkStaff('COMMERCIAL', 'mentionA')
    const bob = await mkStaff('OPERATIONS', 'mentionB')
    const c = await mkClient('mention')
    const note = await mkNote(c.id, author.id)
    await createComment({ noteId: note.id, authorId: author.id, authorRole: 'COMMERCIAL', content: `Salut @${bob.email} peux-tu vérifier ?` })
    // Notification in-app pour le mentionné
    const notif = await db.notification.findFirst({ where: { userId: bob.id, type: 'NOTE_MENTION', channel: 'IN_APP' } })
    expect(notif).not.toBeNull()
    // Audits NOTE_COMMENT + NOTE_MENTION avec mentionCount = 1 (metadata only)
    const auditComment = await db.auditLog.findFirst({ where: { action: 'NOTE_COMMENT', entity: 'NoteComment' }, orderBy: { createdAt: 'desc' } })
    expect(JSON.parse(auditComment!.meta!).mentionCount).toBe(1)
    const auditMention = await db.auditLog.findFirst({ where: { action: 'NOTE_MENTION', entity: 'NoteComment' }, orderBy: { createdAt: 'desc' } })
    expect(auditMention).not.toBeNull()
    expect(auditMention!.actorId).toBe(author.id)
    expect(JSON.parse(auditMention!.meta!).mentionCount).toBe(1)
    // Le contenu du commentaire n'est jamais loggé
    expect(auditMention!.meta).not.toContain('vérifier')
  })

  it('parseMentions : résout @[userId] et @email actifs (dédupliqués) ; inactif/inconnu → warnings, jamais d\u2019exception', async () => {
    const bob = await mkStaff('OPERATIONS', 'parseB')
    const parsed = await parseMentions(`@[${bob.id}] @${bob.email} @inconnu@test.hpp`)
    expect(parsed.userIds).toEqual([bob.id]) // dédoublonné (bracket + email = même user)
    expect(parsed.warnings).toEqual(['@inconnu@test.hpp'])
    // Staff désactivé → mention non résolue (warning), sans exception
    await db.user.update({ where: { id: bob.id }, data: { isActive: false } })
    const parsedInactive = await parseMentions(`@[${bob.id}] @${bob.email}`)
    expect(parsedInactive.userIds).toEqual([])
    expect(parsedInactive.warnings).toContain(`@${bob.email}`)
  })
})
