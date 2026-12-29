'use client'

/**
 * useRealtimeStream (Phase 5) — hook SSE avec reconnexion auto (backoff 3 s/10 s/30 s).
 * Le navigateur EventSource porte les cookies de session (auth par cookie — jamais query token).
 */
import { useEffect, useRef, useState } from 'react'

export function useRealtimeStream(threadId: string, onMessage: (messages: unknown[]) => void) {
  const [connected, setConnected] = useState(false)
  const attemptRef = useRef(0)
  const esRef = useRef<EventSource | null>(null)
  const backoffs = [3000, 10000, 30000]

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    function connect() {
      if (cancelled) return
      const es = new EventSource(`/api/portail/messages/${threadId}/stream`)
      esRef.current = es
      es.addEventListener('open', () => {
        setConnected(true)
        attemptRef.current = 0
      })
      es.addEventListener('message', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { messages: unknown[] }
          if (data.messages?.length) onMessage(data.messages)
        } catch {
          /* event malformé — ignore */
        }
      })
      es.addEventListener('error', () => {
        setConnected(false)
        es.close()
        if (cancelled) return
        const wait = backoffs[Math.min(attemptRef.current, backoffs.length - 1)]
        attemptRef.current += 1
        timer = setTimeout(connect, wait)
      })
    }

    connect()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      esRef.current?.close()
      setConnected(false)
    }
  }, [threadId, onMessage])

  return { connected }
}
