'use client'

/**
 * BottomSheet Vaul — implémentation complète, chargée en lazy par bottom-sheet.tsx
 * (dynamic import au premier ouvert — ~11 KB gzip économisés sur l'initial).
 */
import { Drawer as VaulDrawer } from 'vaul'
import { X } from 'lucide-react'

export default function BottomSheetVaul({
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
  return (
    <VaulDrawer.Root open={open} onOpenChange={onOpenChange} repositionInputs={false}>
      <VaulDrawer.Portal>
        <VaulDrawer.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <VaulDrawer.Content
          className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-lg rounded-t-3xl bg-white shadow-2xl outline-none"
          style={{ maxHeight }}
        >
          <div className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-slate-300" aria-hidden />
          {title && (
            <div className="flex items-center justify-between px-5 pt-3 pb-1">
              <VaulDrawer.Title className="text-base font-bold text-slate-900">{title}</VaulDrawer.Title>
              <button
                type="button"
                aria-label="Fermer"
                onClick={() => onOpenChange(false)}
                className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {!title && <VaulDrawer.Title className="sr-only">Feuille</VaulDrawer.Title>}
          <VaulDrawer.Description className="sr-only">Formulaire ou détails</VaulDrawer.Description>
          <div className="overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-2" style={{ maxHeight: `calc(${maxHeight} - 48px)` }}>
            {children}
          </div>
        </VaulDrawer.Content>
      </VaulDrawer.Portal>
    </VaulDrawer.Root>
  )
}
