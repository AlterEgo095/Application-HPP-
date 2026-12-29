'use client'

/** Phase 8C — ResumeCard : reprendre là où l'utilisateur s'était arrêté. */
import { useRouter } from 'next/navigation'
import { ArrowRight, History, X } from 'lucide-react'

export default function ResumeCard({
  lastPage,
  lastAction,
  onDismiss,
}: {
  lastPage: string
  lastAction: string
  onDismiss: () => void
}) {
  const router = useRouter()
  return (
    <div
      data-testid="wb-resume-card"
      className="fixed inset-x-4 bottom-24 z-40 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50">
        <History className="h-4 w-4 text-[#0B5FFF]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-slate-900">Reprendre où vous en étiez</p>
        <p className="truncate text-[10px] text-slate-500">
          {lastAction} · <span className="font-mono">{lastPage.split('?')[0]}</span>
        </p>
      </div>
      <button
        type="button"
        data-testid="wb-resume-go"
        onClick={() => {
          onDismiss()
          router.push(lastPage)
        }}
        className="flex shrink-0 items-center gap-1 rounded-xl bg-[#0B5FFF] px-3 py-2 text-xs font-bold text-white"
      >
        Reprendre <ArrowRight className="h-3 w-3" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onDismiss}
        data-testid="wb-dismiss"
        aria-label="Masquer la carte de reprise"
        className="shrink-0 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  )
}
