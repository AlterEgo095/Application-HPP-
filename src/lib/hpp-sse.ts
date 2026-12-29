/**
 * SSE helper (Phase 5 §3.2) — stream ReadableStream avec authentification
 * déjà faite par l'appelant (withClientScope / withGestion). Le flux sonde la
 * callback provider toutes les 2 s et pousse les nouveaux messages ; heartbeat
 * toutes les 15 s ; fermeture propre sur abort du client.
 */
export interface SseOptions {
  signal: AbortSignal
  /** Retourne les données à pousser (null = rien de neuf). */
  poll: () => Promise<{ event: string; data: unknown }[] | null>
  /** Intervalle de polling (ms). */
  intervalMs?: number
  /** Durée max du stream (ms) — le client EventSource reconnnec tout seul. */
  maxDurationMs?: number
}

export function sseStream(opts: SseOptions): ReadableStream<Uint8Array> {
  const intervalMs = opts.intervalMs ?? 2000
  const maxDurationMs = opts.maxDurationMs ?? 5 * 60_000 // 5 min max, reconnexion auto côté client
  const encoder = new TextEncoder()

  return new ReadableStream({
    async start(controller) {
      let closed = false
      const close = () => {
        if (closed) return
        closed = true
        try {
          controller.close()
        } catch {
          /* déjà fermé */
        }
      }
      const onAbort = () => close()
      opts.signal.addEventListener('abort', onAbort)

      const send = (event: string, data: unknown) => {
        if (closed) return
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }
      send('open', { ok: true })

      const started = Date.now()
      const tick = async () => {
        if (closed) return
        if (opts.signal.aborted || Date.now() - started > maxDurationMs) {
          opts.signal.removeEventListener('abort', onAbort)
          return close()
        }
        try {
          const items = await opts.poll()
          if (items && items.length > 0 && !closed) {
            for (const item of items) send(item.event, item.data)
          } else if (!closed) {
            controller.enqueue(encoder.encode(': heartbeat\n\n'))
          }
        } catch {
          // erreur de poll → on ferme, le client reconnected (backoff)
          opts.signal.removeEventListener('abort', onAbort)
          return close()
        }
        setTimeout(() => void tick(), intervalMs)
      }
      void tick()
    },
  })
}

/** Réponse SSE standard (headers no-cache, Keep-Alive). */
export function sseResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
