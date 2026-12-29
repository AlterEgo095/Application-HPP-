'use client'

/**
 * /gestion/emails — Phase 8G-1 (restauration FS) : journal des emails composés.
 *
 * Liste METADATA ONLY (subject, to, statut, reprises, date, erreur) — le body
 * n'est jamais affiché ni requêté (§7 8G). Filtres TOUS/PENDING/SENT/FAILED.
 * « Nouvel email » → EmailComposer (confirmation 2 étapes, jamais d'auto-send).
 * Retry (ADMIN uniquement, probe /api/gestion/users) sur FAILED ou PENDING
 * déjà retenté — OPERATIONS/COMMERCIAL ne voient pas le bouton (403 API).
 */
import { useCallback, useEffect, useState } from 'react'
import { Mail, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { EmailComposer } from '@/components/hpp/email/email-composer'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'

interface EmailRow {
  id: string
  from: string
  to: string
  cc: string | null
  subject: string
  status: 'PENDING' | 'SENT' | 'FAILED'
  error: string | null
  retryCount: number
  sentAt: string | null
  createdAt: string
  attachments: string | null
}

const FILTERS = ['TOUS', 'PENDING', 'SENT', 'FAILED'] as const
type Filter = (typeof FILTERS)[number]

const STATUS_BADGE: Record<EmailRow['status'], string> = {
  PENDING: 'bg-amber-100 text-amber-800 border-transparent',
  SENT: 'bg-green-100 text-green-800 border-transparent',
  FAILED: 'bg-red-100 text-red-800 border-transparent',
}

export default function GestionEmailsPage() {
  const [filter, setFilter] = useState<Filter>('TOUS')
  const [items, setItems] = useState<EmailRow[] | null>(null)
  const [total, setTotal] = useState(0)
  const [isAdmin, setIsAdmin] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [retryingId, setRetryingId] = useState<string | null>(null)

  // Probe ADMIN (pattern /gestion/more) : /api/gestion/users est réservé ADMIN.
  useEffect(() => {
    api<{ items: unknown[] }>('/api/gestion/users')
      .then(() => setIsAdmin(true))
      .catch(() => setIsAdmin(false))
  }, [])

  const load = useCallback(async () => {
    try {
      const q = filter === 'TOUS' ? '' : `status=${filter}&`
      const d = await api<{ items: EmailRow[]; total: number }>(`/api/gestion/emails/log?${q}limit=50`)
      setItems(d.items)
      setTotal(d.total)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      setItems([])
    }
  }, [filter])

  useEffect(() => {
    setItems(null)
    load()
  }, [load])

  async function retry(id: string) {
    setRetryingId(id)
    try {
      const r = await api<{ ok: boolean; status: EmailRow['status'] }>(`/api/gestion/emails/${id}/retry`, {
        method: 'POST',
      })
      if (r.status === 'SENT') {
        toast.success('Email envoyé')
      } else if (r.status === 'PENDING') {
        toast.success('Nouvelle tentative enregistrée', {
          description: 'File SMTP en attente — envoi dès configuration du serveur d’envoi.',
        })
      } else {
        toast.error('Échec de l’envoi — vérifiez la configuration SMTP')
      }
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setRetryingId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Emails</h1>
        <Button
          type="button"
          data-testid="email-new"
          onClick={() => setComposerOpen(true)}
          className="h-11 rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0a54e6]"
        >
          <Mail className="h-4 w-4" aria-hidden /> Nouvel email
        </Button>
      </div>

      {/* Filtres statut */}
      <div role="group" aria-label="Filtrer par statut" className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            data-testid={`email-filter-${f}`}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`min-h-[44px] rounded-full border px-4 text-xs font-semibold transition-colors ${
              filter === f
                ? 'border-[#0B5FFF] bg-[#0B5FFF] text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            {f === 'TOUS' ? 'TOUS' : f}
          </button>
        ))}
      </div>

      {/* Liste metadata-only (jamais de body affiché) */}
      {items === null ? (
        <SkeletonList rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Mail}
          title="Aucun email"
          description="Les emails composés depuis HPP apparaîtront ici avec leur statut d'envoi."
        />
      ) : (
        <div>
          <p className="mb-2 text-xs text-slate-500" aria-live="polite">
            {total} email{total > 1 ? 's' : ''}
          </p>
          <ul
            className="max-h-96 space-y-3 overflow-y-auto pr-1 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-1.5"
            aria-label="Journal des emails"
          >
            {items.map((row) => {
              const retryable = isAdmin && (row.status === 'FAILED' || (row.status === 'PENDING' && row.retryCount > 0))
              return (
                <li key={row.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="email-row">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{row.subject}</p>
                    <Badge variant="outline" className={STATUS_BADGE[row.status]}>
                      {row.status}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500">{row.to}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span>{fmtDateTime(row.createdAt)}</span>
                    {row.retryCount > 0 && <span>reprises : {row.retryCount}</span>}
                    {row.attachments && <span>PJ</span>}
                  </div>
                  {row.status === 'FAILED' && row.error && (
                    <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{row.error}</p>
                  )}
                  {retryable && (
                    <Button
                      type="button"
                      data-testid="email-retry"
                      variant="outline"
                      size="sm"
                      onClick={() => retry(row.id)}
                      disabled={retryingId === row.id}
                      aria-label={`Réessayer l'envoi : ${row.subject}`}
                      className="mt-3 h-11 rounded-xl border-slate-300 text-xs font-semibold text-slate-700"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${retryingId === row.id ? 'animate-spin' : ''}`} aria-hidden />
                      Réessayer
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <EmailComposer open={composerOpen} onOpenChange={setComposerOpen} />
    </div>
  )
}
