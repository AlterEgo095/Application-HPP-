'use client'

/**
 * OfflineBanner (Phase 6.5, D19) — bandeau hors-ligne + compteur de mutations
 * en attente de synchronisation (badge ⏳).
 */
import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'
import { onQueueChange, pendingMutationsCount, initOfflineQueue } from '@/lib/hpp-offline'

export function OfflineBanner() {
  const [offline, setOffline] = useState(false)
  const [pending, setPending] = useState(0)

  useEffect(() => {
    // Phase 6.5 D19 : replay de la queue au boot (si en ligne) + à chaque retour réseau
    initOfflineQueue()
    const update = () => setOffline(!navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)

    // Compteur mutations en attente (init + à chaque sync/enqueue)
    void pendingMutationsCount().then(setPending)
    const off = onQueueChange(() => {
      void pendingMutationsCount().then(setPending)
    })

    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      off()
    }
  }, [])

  if (!offline && pending === 0) return null
  return (
    <div role="status" className="sticky top-0 z-50 bg-slate-900 px-4 py-2 text-center text-sm font-medium text-amber-300">
      <span className="inline-flex flex-wrap items-center justify-center gap-2">
        <WifiOff className="h-4 w-4" aria-hidden />
        {offline && <span>Hors ligne — les données affichées sont les dernières synchronisées</span>}
        {!offline && pending > 0 && <span>Reconnecté — synchronisation…</span>}
        {pending > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-300/15 px-2 py-0.5 text-xs font-semibold text-amber-200">
            ⏳ {pending} en attente de sync
          </span>
        )}
      </span>
    </div>
  )
}
