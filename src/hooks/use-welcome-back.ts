'use client'

/**
 * Phase 8C — hook Welcome Back : capture continue de la dernière page visitée
 * (dernier changement de route AVANT logout/déconnexion = sémantique "au logout")
 * + catégorisation du retour à l'arrivée sur l'app.
 *
 * Ordre garanti : à l'arrivée, on LIT l'entrée de la session précédente AVANT
 * d'écrire la page courante (un seul effet mount → aucune race).
 * Dismiss : sessionStorage (par onglet) — respecté toute la session.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import {
  WB_STORAGE_KEY,
  WB_DISMISS_KEY,
  classifyEntry,
  readWelcomeBackEntry,
  writeWelcomeBackEntry,
  routeActionLabel,
  type WelcomeBackState,
} from '@/lib/hpp-welcome-back'

function safeLocal(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}

function safeSession(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : undefined
  } catch {
    return undefined
  }
}

export function useWelcomeBack(): { welcome: WelcomeBackState | null; dismiss: () => void; currentPath: string } {
  const pathname = usePathname()
  const [welcome, setWelcome] = useState<WelcomeBackState | null>(null)
  const lastWrittenRef = useRef<string | null>(null)

  // Mount : lire (session précédente) PUIS écrire (page courante) — bloc différé
  // (ordre read→write garanti dans le même callback ; règle set-state-in-effect)
  useEffect(() => {
    const t = setTimeout(() => {
      const local = safeLocal()
      const session = safeSession()
      const dismissedThisSession = session?.getItem(WB_DISMISS_KEY) === '1'
      if (!dismissedThisSession) {
        const entry = readWelcomeBackEntry(local, WB_STORAGE_KEY)
        if (entry) {
          const mode = classifyEntry(entry.timestamp, Date.now())
          if (mode !== 'NONE') setWelcome({ mode, entry })
        }
      }
      writeWelcomeBackEntry(local, {
        lastPage: pathname,
        lastAction: routeActionLabel(pathname),
        timestamp: Date.now(),
        dismissedAt: null,
      }, WB_STORAGE_KEY)
      lastWrittenRef.current = pathname
    }, 0)
    return () => clearTimeout(t)
  }, [])

  // Navigations suivantes : mise à jour continue de lastPage/lastAction/timestamp
  useEffect(() => {
    if (lastWrittenRef.current === null) return // mount déjà géré
    if (lastWrittenRef.current === pathname) return
    writeWelcomeBackEntry(safeLocal(), {
      lastPage: pathname,
      lastAction: routeActionLabel(pathname),
      timestamp: Date.now(),
      dismissedAt: null,
    }, WB_STORAGE_KEY)
    lastWrittenRef.current = pathname
  }, [pathname])

  const dismiss = useCallback(() => {
    try {
      safeSession()?.setItem(WB_DISMISS_KEY, '1')
    } catch {
      // silencieux
    }
    const entry = readWelcomeBackEntry(safeLocal(), WB_STORAGE_KEY)
    if (entry) {
      writeWelcomeBackEntry(safeLocal(), { ...entry, dismissedAt: Date.now() }, WB_STORAGE_KEY)
    }
    setWelcome(null)
  }, [])

  return { welcome, dismiss, currentPath: pathname }
}
