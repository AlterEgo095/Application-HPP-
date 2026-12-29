'use client'

/**
 * NotificationPermissionPrompt (Phase 6.5, D18) — banner DISCRET "Activer les notifications ?".
 * Règles produit :
 * - JAMAIS au premier écran : affiché après 1re action utile (signal custom) OU ≥ 3 pages vues
 * - permission 'denied' → ne s'affiche jamais (fallback cloche in-app)
 * - permission accordée/refusée une fois → localStorage hpp_push_asked, plus jamais re-demandé
 */
import { useCallback, useEffect, useState } from 'react'
import { Bell, X } from 'lucide-react'
import { pushPermission, pushSupported, subscribePush } from '@/lib/hpp-push-client'

const ASKED_KEY = 'hpp_push_asked'
const NAV_KEY = 'hpp_nav_count'
const MIN_PAGES = 3

export function NotificationPermissionPrompt() {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)

  const maybeShow = useCallback(() => {
    if (!pushSupported()) return
    if (pushPermission() !== 'default') return
    try {
      if (localStorage.getItem(ASKED_KEY) === '1') return
      const nav = Number(localStorage.getItem(NAV_KEY) ?? '0')
      if (nav < MIN_PAGES) return
      setVisible(true)
    } catch {
      // localStorage indisponible — pas de prompt
    }
  }, [])

  // Compteur de navigation (pages vues dans le portail) + signal post-action
  useEffect(() => {
    try {
      const nav = Number(localStorage.getItem(NAV_KEY) ?? '0')
      localStorage.setItem(NAV_KEY, String(nav + 1))
    } catch {
      // no-op
    }
    const onSignal = () => {
      try {
        // 1re action utile (consultation colis / création devis) → autorisé immédiatement
        localStorage.setItem(NAV_KEY, String(MIN_PAGES))
      } catch {
        // no-op
      }
      maybeShow()
    }
    window.addEventListener('hpp-push-signal', onSignal)
    // léger délai : jamais au render initial
    const t = setTimeout(maybeShow, 1200)
    return () => {
      window.removeEventListener('hpp-push-signal', onSignal)
      clearTimeout(t)
    }
  }, [maybeShow])

  function dismiss() {
    try {
      localStorage.setItem(ASKED_KEY, '1')
    } catch {
      // no-op
    }
    setVisible(false)
  }

  async function accept() {
    setBusy(true)
    try {
      const r = await subscribePush()
      if (r.ok) {
        try {
          localStorage.setItem(ASKED_KEY, '1')
        } catch {
          // no-op
        }
        setVisible(false)
        const { toast } = await import('sonner')
        toast.success('Notifications activées', { description: 'Vous serez alerté de l\u2019avancement de vos dossiers.' })
      } else {
        const { toast } = await import('sonner')
        toast.error(r.error ?? 'Activation impossible')
        dismiss()
      }
    } finally {
      setBusy(false)
    }
  }

  if (!visible) return null
  return (
    <div
      role="dialog"
      aria-label="Activer les notifications"
      className="fixed inset-x-3 bottom-28 z-50 mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0B5FFF]/10">
          <Bell className="h-5 w-5 text-[#0B5FFF]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">Activer les notifications ?</p>
          <p className="mt-0.5 text-xs text-slate-600">
            Recevez une alerte dès que votre colis avance, qu&apos;un devis ou une facture arrive, ou qu&apos;HPP répond à votre message.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={accept}
              disabled={busy}
              className="rounded-xl bg-[#0B5FFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0052E0] disabled:opacity-60"
            >
              {busy ? 'Activation…' : 'Oui, activer'}
            </button>
            <button type="button" onClick={dismiss} className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
              Plus tard
            </button>
          </div>
        </div>
        <button type="button" onClick={dismiss} aria-label="Fermer" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  )
}

/** Émet le signal "1re action utile" (appelé par les pages colis/devis). */
export function firePushSignal() {
  try {
    window.dispatchEvent(new Event('hpp-push-signal'))
  } catch {
    // no-op
  }
}
