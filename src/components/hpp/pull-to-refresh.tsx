'use client'

/**
 * PullToRefresh (§3.1/§3.4) — geste tactile natif mobile : tirer vers le bas
 * en haut de la liste déclenche le refresh. Indicateur spinner animé.
 */
import { useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'

const PULL_THRESHOLD = 70

export function PullToRefresh({
  onRefresh,
  disabled = false,
  children,
}: {
  onRefresh: () => Promise<void> | void
  disabled?: boolean
  children: React.ReactNode
}) {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef<number | null>(null)

  function onTouchStart(e: React.TouchEvent) {
    if (disabled || refreshing) return
    if (window.scrollY <= 0) startY.current = e.touches[0].clientY
  }
  function onTouchMove(e: React.TouchEvent) {
    if (startY.current === null || disabled || refreshing) return
    const dy = e.touches[0].clientY - startY.current
    if (dy > 0 && window.scrollY <= 0) setPull(Math.min(dy * 0.5, 110))
  }
  async function onTouchEnd() {
    if (startY.current === null) return
    startY.current = null
    if (pull >= PULL_THRESHOLD && !disabled && !refreshing) {
      setRefreshing(true)
      try {
        await onRefresh()
      } finally {
        setRefreshing(false)
        setPull(0)
      }
    } else {
      setPull(0)
    }
  }

  return (
    <div onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <div
        className="flex items-center justify-center overflow-hidden text-slate-500 transition-[height]"
        style={{ height: refreshing ? 44 : pull }}
        aria-hidden={!refreshing && pull === 0}
      >
        <RefreshCw
          className={`h-5 w-5 ${refreshing || pull >= PULL_THRESHOLD ? 'animate-spin text-[#0B5FFF]' : ''}`}
          style={{ transform: `rotate(${pull * 2}deg)` }}
        />
      </div>
      {children}
    </div>
  )
}
