'use client'

/**
 * BottomSheet mobile premium (§6.2) — vaul chargé en LAZY au premier ouvert
 * (dynamic import — ~11 KB gzip économisés sur le bundle initial).
 * Avant chargement : fallback CSS statique (dialog basique, mêmes contenus).
 */
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { X } from 'lucide-react'

const VaulSheet = dynamic(() => import('@/components/hpp/bottom-sheet-vaul'), {
  ssr: false,
  loading: () => null,
})

export function BottomSheet({
  open,
  onOpenChange,
  title,
  children,
  maxHeight = '85vh',
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  title?: string
  children: React.ReactNode
  maxHeight?: string
}) {
  // Ne charge vaul qu'au premier ouvert ; reste monté ensuite (évite le flash).
  // mounted passe à true via le handler d'ouverture (pas d'effect → set-state-in-effect).
  const [mounted, setMounted] = useState(false)
  const handleOpenChange = (v: boolean) => {
    if (v && !mounted) setMounted(true)
    onOpenChange(v)
  }
  // open=true venant de l'extérieur au premier rendu : marquer monté au premier rendu.
  const [wasOpen, setWasOpen] = useState(false)
  if (open && !wasOpen) {
    setWasOpen(true)
    if (!mounted) setMounted(true)
  }

  if (!mounted) {
    if (!open) return null
    return (
      <>
        <div className="fixed inset-0 z-50 bg-black/40" onClick={() => handleOpenChange(false)} />
        <div
          className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-lg rounded-t-3xl bg-white p-5 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-2xl"
          style={{ maxHeight }}
        >
          {title && (
            <div className="flex items-center justify-between pb-1">
              <p className="text-base font-bold text-slate-900">{title}</p>
              <button type="button" aria-label="Fermer" onClick={() => handleOpenChange(false)} className="rounded-full p-1.5 text-slate-500">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {!title && <p className="sr-only">Feuille</p>}
          <div className="overflow-y-auto" style={{ maxHeight: `calc(${maxHeight} - 48px)` }}>
            {children}
          </div>
        </div>
      </>
    )
  }

  return (
    <VaulSheet open={open} onOpenChange={handleOpenChange} title={title} maxHeight={maxHeight}>
      {children}
    </VaulSheet>
  )
}
