'use client'

/** Phase 8C — toast Welcome Back (lazy-loadé). RETURN_SOON → "Bon retour",
 *  RETURN_LATER → "Nouvelles activités : N notifications" (compteur via API existante). */
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { api } from '@/lib/hpp-client'

export default function WelcomeBackToast({
  mode,
  lastAction,
  scope,
  onDismiss,
}: {
  mode: 'RETURN_SOON' | 'RETURN_LATER'
  lastAction: string
  scope: 'PORTAIL' | 'GESTION'
  onDismiss: () => void
}) {
  const [unread, setUnread] = useState<number | null>(null)

  useEffect(() => {
    if (mode !== 'RETURN_LATER') return
    const url = scope === 'PORTAIL' ? '/api/portail/notifications' : '/api/gestion/notifications'
    let alive = true
    api<{ unread: number }>(url)
      .then((d) => {
        if (alive) setUnread(d.unread)
      })
      .catch(() => {
        if (alive) setUnread(null)
      })
    return () => {
      alive = false
    }
  }, [mode, scope])

  // Auto-dismiss toast après 6 s (anti-spam) — le ResumeCard reste disponible
  useEffect(() => {
    const t = setTimeout(() => onDismiss(), 6000)
    return () => clearTimeout(t)
     
  }, [])

  return (
    <div
      role="status"
      data-testid="wb-toast"
      className="fixed inset-x-4 top-3 z-50 flex items-start gap-2 rounded-2xl bg-slate-900 px-3.5 py-3 text-white shadow-lg"
    >
      <div className="min-w-0 flex-1">
        {mode === 'RETURN_SOON' ? (
          <p className="text-sm font-semibold">
            Bon retour ! Vous étiez sur <span className="text-[#7EB0FF]">{lastAction}</span>
          </p>
        ) : (
          <p className="text-sm font-semibold">
            Nouvelles activités : <span className="text-[#7EB0FF]">{unread === null ? '—' : unread} notification(s)</span>
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        data-testid="wb-toast-dismiss"
        aria-label="Fermer le message de retour"
        className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  )
}
