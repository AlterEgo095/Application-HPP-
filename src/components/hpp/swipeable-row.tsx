'use client'

/**
 * SwipeableRow (§3.1) — ligne swipeable sans framer-motion (budget bundle) :
 * drag tactile via touch events + transitions CSS. Swipe gauche → action
 * principale, swipe droite → action secondaire. Désactivée hors ligne.
 */
import { useRef, useState } from 'react'

export interface SwipeAction {
  label: string
  icon?: React.ReactNode
  bg: string // classes bg + text
  onAction: () => void
}

const THRESHOLD = 80
const MAX_DRAG = 120

export function SwipeableRow({
  leftAction,
  rightAction,
  disabled = false,
  children,
  testId,
}: {
  leftAction?: SwipeAction
  rightAction?: SwipeAction
  disabled?: boolean
  children: React.ReactNode
  testId?: string
}) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [snapping, setSnapping] = useState(false)
  const startX = useRef(0)

  function trigger(action: SwipeAction | undefined, dir: 1 | -1) {
    if (!action) return
    setSnapping(true)
    setDx(dir * 400)
    setTimeout(() => {
      action.onAction()
      setDx(0)
      setSnapping(false)
    }, 240)
  }

  function onTouchStart(e: React.TouchEvent) {
    if (disabled) return
    startX.current = e.touches[0].clientX
    setDragging(true)
  }
  function onTouchMove(e: React.TouchEvent) {
    if (!dragging || disabled) return
    const delta = e.touches[0].clientX - startX.current
    // Autorise seulement la direction ayant une action
    if (delta < 0 && !leftAction) return
    if (delta > 0 && !rightAction) return
    setDx(Math.max(-MAX_DRAG, Math.min(MAX_DRAG, delta)))
  }
  function onTouchEnd() {
    if (!dragging) return
    setDragging(false)
    if (dx <= -THRESHOLD) trigger(leftAction, -1)
    else if (dx >= THRESHOLD) trigger(rightAction, 1)
    else {
      setSnapping(true)
      setDx(0)
      setTimeout(() => setSnapping(false), 220)
    }
  }

  return (
    <div className="relative overflow-hidden rounded-2xl" data-hpp-swipeable={testId ?? 'row'}>
      {/* Fond d'action gauche (revealed par swipe droite) */}
      {rightAction && (
        <div className={`absolute inset-y-0 left-0 flex w-24 items-center justify-center ${rightAction.bg}`}>
          <span className="flex flex-col items-center gap-0.5 text-xs font-semibold">
            {rightAction.icon}
            {rightAction.label}
          </span>
        </div>
      )}
      {/* Fond d'action droit (revealed par swipe gauche) */}
      {leftAction && (
        <div className={`absolute inset-y-0 right-0 flex w-24 items-center justify-center ${leftAction.bg}`}>
          <span className="flex flex-col items-center gap-0.5 text-xs font-semibold">
            {leftAction.icon}
            {leftAction.label}
          </span>
        </div>
      )}
      <div
        style={{
          transform: `translateX(${dx}px)`,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          touchAction: 'pan-y',
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        className="relative bg-white"
      >
        {children}
      </div>
      {snapping && <div className="absolute inset-0" aria-hidden />}
    </div>
  )
}
