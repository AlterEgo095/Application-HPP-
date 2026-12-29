'use client'

/**
 * Phase 8G-3 (D-P8G-3) — NoteComments : fil collaboratif d'une note interne.
 * Sheet desktop-friendly : thread (asc), réactions 5 emojis fixes (toggle
 * idempotent), édition (fenêtre 5 min côté service), suppression soft, composer
 * avec autocomplétion de mentions staff (@).
 *
 * INC-8G-5 : le brouillon (draft) vit en état LOCAL au composant + callbacks par
 * refs — un re-render du parent (reload des notes) ne le réinitialise JAMAIS.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, MessageSquare, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { NOTE_EMOJIS } from '@/lib/hpp-note-emojis'

export interface NoteCommentsProps {
  noteId: string
  open: boolean
  onOpenChange: (v: boolean) => void
  onCountChange?: (n: number) => void
}

interface ReactionGroup {
  emoji: string
  count: number
  mine: boolean
  users: string[]
}

interface CommentItem {
  id: string
  content: string
  createdAt: string
  updatedAt: string
  author: { id: string; name: string; role: string }
  reactions: ReactionGroup[]
  canEdit: boolean
  canDelete: boolean
}

interface CommentsPayload {
  items: CommentItem[]
  total: number
}

interface MentionUser {
  id: string
  name: string
  email?: string
}

const ERROR_MESSAGES: Record<string, string> = {
  EMPTY_COMMENT: 'Le commentaire ne peut pas être vide',
  COMMENT_TOO_LONG: 'Commentaire trop long (2000 caractères maximum)',
  EDIT_WINDOW_CLOSED: 'La fenêtre d’édition de 5 minutes est expirée',
  NOT_AUTHOR: 'Seul l’auteur peut modifier ce commentaire',
  ARCHIVED: 'Ce commentaire est archivé',
  NOTE_NOT_FOUND: 'Note introuvable',
  COMMENT_NOT_FOUND: 'Commentaire introuvable',
  INVALID_EMOJI: 'Emoji de réaction invalide',
}

function toastError(e: unknown, fallback: string) {
  const code = e instanceof Error ? e.message : ''
  toast.error(ERROR_MESSAGES[code] ?? fallback)
}

// Cache module : sonde /api/gestion/users (ADMIN) → fallback /api/gestion/staff.
// undefined = pas encore chargé, null = autocomplétion indisponible (@ texte autorisé).
let staffCache: MentionUser[] | null | undefined

async function loadMentionUsers(): Promise<MentionUser[] | null> {
  if (staffCache !== undefined) return staffCache
  try {
    const d = await api<{ items: { id: string; name: string; email?: string }[] }>('/api/gestion/users')
    staffCache = d.items.map((u) => ({ id: u.id, name: u.name, email: u.email }))
    return staffCache
  } catch {
    // Sonde non-ADMIN 403 (ou route absente) → liste staff allégée (tous rôles staff)
    try {
      const d = await api<{ items: { id: string; name: string }[] }>('/api/gestion/staff')
      staffCache = d.items.map((u) => ({ id: u.id, name: u.name }))
      return staffCache
    } catch {
      staffCache = null
      return null
    }
  }
}

/** Token @ en fin de saisie → déclenche l'autocomplétion de mention. */
const MENTION_TRIGGER_RE = /(?:^|\s)@([^\s]*)$/

export function NoteComments({ noteId, open, onOpenChange, onCountChange }: NoteCommentsProps) {
  const [items, setItems] = useState<CommentItem[] | null>(null)
  const [loading, setLoading] = useState(false)
  // INC-8G-5 : brouillon local — ne dépend d'aucune prop parent, jamais réinitialisé
  // par un re-render du parent (les callbacks passent par des refs).
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [staff, setStaff] = useState<MentionUser[] | null | undefined>(undefined)
  const [mentionHint, setMentionHint] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [pendingReaction, setPendingReaction] = useState<string | null>(null)

  const onCountRef = useRef(onCountChange)
  useEffect(() => {
    onCountRef.current = onCountChange
  }, [onCountChange])

  const refresh = useCallback(async () => {
    try {
      const d = await api<CommentsPayload>(`/api/gestion/notes/${noteId}/comments`)
      setItems(d.items)
      onCountRef.current?.(d.total)
    } catch {
      /* garde l'état courant */
    }
  }, [noteId])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    api<CommentsPayload>(`/api/gestion/notes/${noteId}/comments`)
      .then((d) => {
        if (cancelled) return
        setItems(d.items)
        onCountRef.current?.(d.total)
      })
      .catch(() => {
        if (!cancelled) toastError(new Error('NOTE_NOT_FOUND'), 'Commentaires indisponibles')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    void loadMentionUsers().then((s) => {
      if (!cancelled) setStaff(s)
    })
    return () => {
      cancelled = true
    }
  }, [open, noteId])

  const mentionTrigger = MENTION_TRIGGER_RE.exec(draft)
  const showMentionList = Boolean(mentionTrigger && staff && staff.length > 0 && editingId === null)

  function insertMention(u: MentionUser) {
    setDraft((d) => {
      const m = MENTION_TRIGGER_RE.exec(d)
      if (m) return d.slice(0, m.index) + (m[0].startsWith(' ') || m[0].startsWith('\n') ? ' ' : '') + `@[${u.id}] `
      return `${d}@[${u.id}] `
    })
    setMentionHint(`Mention : ${u.name}`)
  }

  async function send() {
    const content = draft.trim()
    if (!content || sending) return
    setSending(true)
    try {
      await api(`/api/gestion/notes/${noteId}/comments`, { method: 'POST', body: JSON.stringify({ content }) })
      setDraft('')
      setMentionHint(null)
      toast.success('Commentaire publié')
      await refresh()
    } catch (e) {
      toastError(e, 'Publication impossible')
    } finally {
      setSending(false)
    }
  }

  async function toggleReaction(c: CommentItem, emoji: string) {
    const key = `${c.id}:${emoji}`
    if (pendingReaction === key) return
    setPendingReaction(key)
    try {
      const group = c.reactions.find((r) => r.emoji === emoji)
      if (group?.mine) {
        await api(`/api/gestion/notes/comments/${c.id}/reactions?emoji=${encodeURIComponent(emoji)}`, { method: 'DELETE' })
      } else {
        await api(`/api/gestion/notes/comments/${c.id}/reactions`, { method: 'POST', body: JSON.stringify({ emoji }) })
      }
      await refresh()
    } catch (e) {
      toastError(e, 'Réaction impossible')
    } finally {
      setPendingReaction(null)
    }
  }

  async function saveEdit(c: CommentItem) {
    const content = editText.trim()
    if (!content || savingEdit) return
    setSavingEdit(true)
    try {
      await api(`/api/gestion/notes/comments/${c.id}`, { method: 'PATCH', body: JSON.stringify({ content }) })
      setEditingId(null)
      setEditText('')
      toast.success('Commentaire modifié')
      await refresh()
    } catch (e) {
      toastError(e, 'Modification impossible')
    } finally {
      setSavingEdit(false)
    }
  }

  async function removeComment(c: CommentItem) {
    // window.confirm acceptable ici (action destructive simple, cible desktop+mobile)
    if (!window.confirm('Supprimer ce commentaire ?')) return
    setDeletingId(c.id)
    try {
      await api(`/api/gestion/notes/comments/${c.id}`, { method: 'DELETE' })
      toast.success('Commentaire supprimé')
      await refresh()
    } catch (e) {
      toastError(e, 'Suppression impossible')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        data-testid="note-comments"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-slate-200">
          <SheetTitle className="text-base font-bold text-slate-900">Commentaires</SheetTitle>
          <SheetDescription className="sr-only">Fil de discussion collaboratif de la note</SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loading ? (
            <SkeletonList rows={2} />
          ) : items && items.length > 0 ? (
            <ul className="space-y-3" aria-label="Fil de commentaires">
              {items.map((c, i) => (
                <li key={c.id} data-testid={`comment-item-${i}`} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-800">{c.author.name}</span>
                      <Badge variant="outline" className="rounded-full px-2 py-0 text-[10px] font-bold text-slate-500">
                        {c.author.role}
                      </Badge>
                    </div>
                    <span className="shrink-0 text-xs text-slate-400">{fmtDateTime(c.createdAt)}</span>
                  </div>

                  {editingId === c.id ? (
                    <div className="mt-3 space-y-2">
                      <Textarea
                        aria-label="Modifier le commentaire"
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        maxLength={2000}
                        rows={3}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => saveEdit(c)}
                          disabled={!editText.trim() || savingEdit}
                          className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-[#0B5FFF] px-4 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {savingEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                          Enregistrer
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null)
                            setEditText('')
                          }}
                          className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-600"
                        >
                          <X className="h-4 w-4" />
                          Annuler
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800">{c.content}</p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Réactions">
                    {NOTE_EMOJIS.map((emoji, ri) => {
                      const group = c.reactions.find((r) => r.emoji === emoji)
                      const count = group?.count ?? 0
                      const mine = group?.mine ?? false
                      return (
                        <button
                          key={emoji}
                          type="button"
                          data-testid={`reaction-${ri}`}
                          aria-pressed={mine}
                          aria-label={`Réagir avec ${emoji} (${count})`}
                          title={group && group.users.length > 0 ? group.users.join(', ') : undefined}
                          onClick={() => toggleReaction(c, emoji)}
                          disabled={pendingReaction === `${c.id}:${emoji}`}
                          className={`inline-flex h-11 min-w-[44px] items-center justify-center gap-1 rounded-full border px-2.5 text-sm transition-transform active:scale-95 ${
                            mine
                              ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 font-semibold text-[#0B5FFF]'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span aria-hidden>{emoji}</span>
                          <span>{count}</span>
                        </button>
                      )
                    })}
                  </div>

                  {(c.canEdit || c.canDelete) && editingId !== c.id && (
                    <div className="mt-2 flex gap-3">
                      {c.canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(c.id)
                            setEditText(c.content)
                          }}
                          className="min-h-[44px] text-xs font-semibold text-[#0B5FFF] hover:underline"
                        >
                          Modifier
                        </button>
                      )}
                      {c.canDelete && (
                        <button
                          type="button"
                          onClick={() => removeComment(c)}
                          disabled={deletingId === c.id}
                          className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-red-600 hover:underline"
                        >
                          {deletingId === c.id && <Loader2 className="h-3 w-3 animate-spin" />}
                          Supprimer
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={MessageSquare} title="Aucun commentaire. Démarrez la discussion." />
          )}
        </div>

        <div className="border-t border-slate-200 bg-white p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <label htmlFor="comment-input" className="sr-only">
            Ajouter un commentaire
          </label>
          <Textarea
            id="comment-input"
            data-testid="comment-input"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setMentionHint(null)
            }}
            maxLength={2000}
            rows={3}
            placeholder="Ajouter un commentaire… (@ pour mentionner)"
          />

          {showMentionList && mentionTrigger && (
            <div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm" data-testid="mention-list">
              {(staff ?? []).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => insertMention(u)}
                  className="flex min-h-[44px] w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                >
                  <span className="font-medium text-slate-800">{u.name}</span>
                  {u.email && <span className="truncate text-xs text-slate-400">{u.email}</span>}
                </button>
              ))}
            </div>
          )}
          {mentionHint && <p className="mt-1 text-xs text-slate-500">{mentionHint}</p>}

          <button
            type="button"
            data-testid="comment-send"
            onClick={send}
            disabled={!draft.trim() || sending}
            aria-label="Envoyer le commentaire"
            className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0B5FFF] text-sm font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            Publier
          </button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

export default NoteComments
