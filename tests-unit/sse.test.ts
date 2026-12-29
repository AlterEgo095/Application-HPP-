/**
 * Phase 7.8 — coverage hpp-sse (stream Server-Sent Events) :
 * event open, push des items de poll, heartbeat si rien de neuf, fermeture sur
 * abort, fermeture sur poll en erreur, maxDurationMs, sseResponse headers.
 * ReadableStream/AbortController natifs Node — aucun appel réseau.
 */
import { describe, expect, it, vi } from 'vitest'
import { sseResponse, sseStream, type SseOptions } from '@/lib/hpp-sse'

async function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>, ms = 3000): Promise<ReadableStreamReadResult<Uint8Array>> {
  return Promise.race([
    reader.read(),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('read timeout — flux non fermé')), ms)),
  ])
}

async function readText(reader: ReadableStreamDefaultReader<Uint8Array>, ms = 3000): Promise<string> {
  const { value, done } = await readChunk(reader, ms)
  if (done) return '<EOF>'
  return new TextDecoder().decode(value)
}

function makeOpts(poll: SseOptions['poll'], overrides: Partial<SseOptions> = {}): SseOptions {
  return { signal: new AbortController().signal, poll, ...overrides }
}

describe('sseStream (Phase 7.8)', () => {
  it('event open immédiat + items de poll + heartbeat quand rien de neuf + close sur abort', async () => {
    let calls = 0
    const poll = vi.fn(async () => {
      calls++
      if (calls === 1) return [{ event: 'message:new', data: { id: 'm1', body: 'hello' } }]
      return null
    })
    const controller = new AbortController()
    const stream = sseStream({ signal: controller.signal, poll, intervalMs: 20, maxDurationMs: 10_000 })
    const reader = stream.getReader()

    expect(await readText(reader)).toBe('event: open\ndata: {"ok":true}\n\n')
    expect(await readText(reader)).toBe('event: message:new\ndata: {"id":"m1","body":"hello"}\n\n')
    expect(await readText(reader)).toBe(': heartbeat\n\n')
    expect(calls).toBeGreaterThanOrEqual(2)

    controller.abort()
    const last = await readChunk(reader)
    expect(last.done).toBe(true)
    expect(poll).toHaveBeenCalled()
  })

  it('poll en erreur → fermeture propre (le client reconnecte)', async () => {
    const poll = vi.fn(async () => {
      throw new Error('db down')
    })
    const stream = sseStream(makeOpts(poll, { intervalMs: 15 }))
    const reader = stream.getReader()
    expect(await readText(reader)).toBe('event: open\ndata: {"ok":true}\n\n')
    const last = await readChunk(reader)
    expect(last.done).toBe(true)
  })

  it('maxDurationMs atteint → fermeture automatique du flux', async () => {
    const poll = vi.fn(async () => null)
    const stream = sseStream(makeOpts(poll, { intervalMs: 10, maxDurationMs: 60 }))
    const reader = stream.getReader()
    expect(await readText(reader)).toBe('event: open\ndata: {"ok":true}\n\n')
    // lectures successives (heartbeats) jusqu'à fermeture
    const deadline = Date.now() + 3000
    let done = false
    while (Date.now() < deadline) {
      const r = await readChunk(reader)
      if (r.done) {
        done = true
        break
      }
    }
    expect(done).toBe(true)
    expect(poll).toHaveBeenCalled()
  })

  it('items multiples d’un même tick → un chunk SSE par item', async () => {
    const poll = vi.fn(async () => [
      { event: 'a', data: { n: 1 } },
      { event: 'b', data: { n: 2 } },
    ])
    const stream = sseStream(makeOpts(poll, { intervalMs: 20 }))
    const reader = stream.getReader()
    expect(await readText(reader)).toBe('event: open\ndata: {"ok":true}\n\n')
    expect(await readText(reader)).toBe('event: a\ndata: {"n":1}\n\n')
    expect(await readText(reader)).toBe('event: b\ndata: {"n":2}\n\n')
    // cancel pour terminer proprement
    await reader.cancel().catch(() => undefined)
  })

  it('abort pendant les lectures → fermeture propre sans lever (chunks en file lus d’abord)', async () => {
    const controller = new AbortController()
    const poll = vi.fn(async () => null)
    const stream = sseStream({ signal: controller.signal, poll, intervalMs: 5 })
    const reader = stream.getReader()
    await readText(reader)
    controller.abort()
    // des heartbeats peuvent encore être en file → boucler jusqu'à done
    const deadline = Date.now() + 3000
    let done = false
    while (Date.now() < deadline) {
      const r = await readChunk(reader)
      if (r.done) {
        done = true
        break
      }
    }
    expect(done).toBe(true)
  })
})

describe('sseResponse (Phase 7.8)', () => {
  it('headers SSE standard : event-stream, no-cache, keep-alive, X-Accel-Buffering no', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.close()
      },
    })
    const res = sseResponse(stream)
    expect(res.headers.get('Content-Type')).toBe('text/event-stream; charset=utf-8')
    expect(res.headers.get('Cache-Control')).toBe('no-cache, no-transform')
    expect(res.headers.get('Connection')).toBe('keep-alive')
    expect(res.headers.get('X-Accel-Buffering')).toBe('no')
    expect(res.body).toBe(stream)
  })
})
