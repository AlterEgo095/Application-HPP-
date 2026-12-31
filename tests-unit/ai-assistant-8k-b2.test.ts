/**
 * Phase 8K-B2 (P0-3) — tests streaming SSE + markdown de l'assistant.
 * Complète ai-assistant-8d3.test.ts (mode bloc inchangé).
 * Couvre :
 *  - Streaming SSE : mock NVIDIA stream:true → tokens reçus PROGRESSIVEMENT
 *    (events token dans l'ordre), event done (contrat iaAvailable/provider),
 *    request body stream:true, audit AI_CHAT_REQUEST metadata-only + mode:stream
 *  - Filtre <think> PROGRESSIF : tag coupé entre deux deltas — le raisonnement
 *    n'est JAMAIS exposé (8I) en streaming
 *  - Kill switch HPP_AI_STREAM=off + Accept SSE → bloc JSON (stream:false)
 *  - Fallback transparent : provider KO → events fallback (rule-based complet)
 *    + done fallbackUsed=true ; erreur À MI-FLUX → tokens partiels puis fallback
 *  - Markdown XSS : <script>, javascript:, images → inertes (renderToStaticMarkup)
 *  - Rate limit 429 conservé en SSE · OPERATIONS 403 conservé · 0 PII conservé
 */
import { NextRequest } from 'next/server'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const store = new Map<string, { value: string; options?: Record<string, unknown> }>()
  return {
    store,
    get: (name: string) => {
      const hit = store.get(name)
      return hit ? { name, value: hit.value } : undefined
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      store.set(name, { value, options })
    },
    clear: () => store.clear(),
  }
})

const f = vi.hoisted(() => ({
  calls: [] as { url: string; init: { headers?: Record<string, string>; body?: string } }[],
  impl: null as null | (() => Promise<{ ok: boolean; status: number; body?: ReadableStream<Uint8Array>; json: () => Promise<unknown>; text: () => Promise<string> }>),
}))

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: h.get, set: h.set }),
}))

import { db } from '@/lib/db'
import { GESTION_COOKIE, signAccessToken } from '@/lib/hpp-auth'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { buildAssistantContext } from '@/lib/hpp-ai-assistant'
import { MarkdownMessage } from '@/components/hpp/assistant/markdown-message'
import { cleanupDb } from './cleanup'
import * as chatRoute from '@/app/api/gestion/assistant/chat/route'

let seq = 0
const rand = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** Corps SSE NVIDIA simulé — frames émises séquentiellement (tokens séparés). */
function sseBody(frames: string[], delayMs = 0): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const fr of frames) {
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs))
        controller.enqueue(new TextEncoder().encode(fr))
      }
      controller.close()
    },
  })
}

function delta(content: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
}

/** Impl provider STREAMING simulé — mode pull : chaque pull délivre UNE frame,
 *  puis erreur (errorAfter frames délivrées) ou fermeture propre. */
function nvStream(frames: string[], opts: { errorAfter?: number; delayMs?: number; status?: number } = {}) {
  f.impl = async () => {
    if (opts.status && opts.status !== 200) {
      return { ok: false, status: opts.status, json: async () => ({}), text: async () => 'stream KO' }
    }
    let idx = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        // l'erreur PRIME dès que errorAfter frames ont été délivrées (mi-flux)
        if (opts.errorAfter !== undefined && idx >= opts.errorAfter) {
          controller.error(new Error('flux interrompu (mock)'))
          return
        }
        if (idx < frames.length) {
          const fr = frames[idx++]
          controller.enqueue(new TextEncoder().encode(fr))
          return
        }
        controller.close()
      },
    })
    return { ok: true, status: 200, body, json: async () => ({}), text: async () => '' }
  }
}

async function mkStaff(role: string) {
  seq++
  return db.user.create({
    data: { email: `b2-${role.toLowerCase()}-${seq}-${rand()}@test.hpph.net`, passwordHash: 'x-not-used-here', name: `B2 ${role}`, role },
  })
}

/** Fixture minimale : ADMIN + client piégé (PII en base) + paiement. */
async function seedMinimal() {
  const admin = await mkStaff('ADMIN')
  seq++
  await db.client.create({
    data: {
      name: 'Client Confidentiel B2',
      status: 'ACTIVE',
      email: 'confidentiel.leak@example.com',
      phone: '+243998877665',
      address: '12 Avenue des Fuites, Kinshasa',
    },
  })
  return { admin }
}

async function loginAs(u: { id: string; role: string }) {
  const jwt = await signAccessToken({ sub: u.id, role: u.role, clientId: undefined, scope: 'GESTION', ver: 0 })
  h.set(GESTION_COOKIE, jwt)
}

function postChat(message: string, acceptSse = false) {
  return chatRoute.POST(
    new NextRequest('http://localhost/api/gestion/assistant/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(acceptSse ? { accept: 'text/event-stream' } : {}) },
      body: JSON.stringify({ message }),
    }),
  )
}

interface SseEvent {
  event: string
  data: Record<string, unknown>
}

/** Lit la réponse SSE jusqu'à fermeture (garde timeout). */
async function readSseEvents(res: Response, timeoutMs = 5000): Promise<SseEvent[]> {
  const reader = (res.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  let buf = ''
  const events: SseEvent[] = []
  const loop = async () => {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let sep: number
      while ((sep = buf.indexOf('\n\n')) !== -1) {
        const raw = buf.slice(0, sep)
        buf = buf.slice(sep + 2)
        let event = 'message'
        let data = ''
        for (const line of raw.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:')) data += line.slice(5).trim()
        }
        if (data) events.push({ event, data: JSON.parse(data) as Record<string, unknown> })
      }
    }
  }
  await Promise.race([
    loop(),
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('SSE read timeout — flux non fermé')), timeoutMs)),
  ])
  return events
}

beforeEach(() => {
  f.calls = []
  f.impl = null
  Object.assign(process.env, { HPP_LLM_PROVIDER: 'nvidia', NVIDIA_API_KEY: 'nvapi-TEST-KEY-UNIT-B2' })
  delete process.env.HPP_AI_ASSISTANT
  delete process.env.HPP_AI_STREAM
  delete process.env.HPP_NVIDIA_MODEL
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string | URL, init: { headers?: Record<string, string>; body?: string } = {}) => {
      f.calls.push({ url: String(url), init })
      if (!f.impl) throw new Error('fetch stub non configuré pour ce test')
      return f.impl()
    }),
  )
})

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete process.env.HPP_AI_ASSISTANT
  delete process.env.HPP_AI_STREAM
  delete process.env.HPP_LLM_PROVIDER
  delete process.env.NVIDIA_API_KEY
  delete process.env.HPP_NVIDIA_MODEL
  h.clear()
  await cleanupDb()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('8K-B2 — streaming SSE (P0-3.b)', () => {
  it('tokens reçus PROGRESSIVEMENT (events token dans lordre) + done contrat + stream:true provider', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    nvStream([delta('Résumé'), delta(' : '), delta('42 clients'), delta(' actifs.'), 'data: [DONE]\n\n'])
    const res = await postChat('Résumé du jour', true)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(res.headers.get('cache-control')).toContain('no-cache')

    const events = await readSseEvents(res)
    // open d'abord, done en dernier
    expect(events[0].event).toBe('open')
    expect(events[events.length - 1].event).toBe('done')
    // tokens PROGRESSIFS : 4 events token séparés, dans l'ordre
    const tokens = events.filter((e) => e.event === 'token')
    expect(tokens.length).toBe(4)
    expect(tokens.map((t) => t.data.t)).toEqual(['Résumé', ' : ', '42 clients', ' actifs.'])
    const full = tokens.map((t) => t.data.t).join('')
    expect(full).toBe('Résumé : 42 clients actifs.')
    // contrat done
    const done = events[events.length - 1]
    expect(done.data).toMatchObject({ fallbackUsed: false, iaAvailable: true, provider: 'nvidia', mode: 'stream' })
    expect(typeof done.data.durationMs).toBe('number')
    expect((done.data.suggestions as string[]).length).toBe(5)
    // provider appelé AVEC stream:true
    expect(f.calls).toHaveLength(1)
    const body = JSON.parse(f.calls[0].init.body!) as { stream: boolean; model: string }
    expect(body.stream).toBe(true)
    expect(body.model).toBe('nvidia/nemotron-3.5-super-vl-120b-a12b')
    // audit metadata-only + mode stream, jamais le contenu
    const audit = await db.auditLog.findFirst({ where: { actorId: admin.id, action: 'AI_CHAT_REQUEST' } })
    expect(audit).not.toBeNull()
    const meta = JSON.parse(audit!.meta!) as Record<string, unknown>
    expect(meta).toMatchObject({ textLength: 14, fallbackUsed: false, iaAvailable: true, mode: 'stream', provider: 'nvidia' })
    const metaJson = JSON.stringify(meta)
    expect(metaJson).not.toContain('Résumé : 42 clients actifs.') // réponse jamais loggée
    expect(metaJson).not.toContain('Résumé du jour') // message jamais loggé
  })

  it('filtre <think> PROGRESSIF — tag coupé entre deux deltas : raisonnement jamais exposé', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    nvStream([delta('<thi'), delta('nk>REASONING_HIDDEN</thi'), delta('nk>'), delta('Réponse '), delta('finale.'), 'data: [DONE]\n\n'])
    const res = await postChat('question', true)
    const events = await readSseEvents(res)
    const tokens = events.filter((e) => e.event === 'token').map((t) => t.data.t as string)
    const joined = tokens.join('')
    expect(joined).toBe('Réponse finale.')
    for (const t of tokens) {
      expect(t).not.toContain('REASONING_HIDDEN')
      expect(t.toLowerCase()).not.toContain('<think')
      expect(t.toLowerCase()).not.toContain('</think')
    }
    const done = events[events.length - 1]
    expect(done.data.fallbackUsed).toBe(false)
    expect(done.data.iaAvailable).toBe(true)
  })

  it('kill switch HPP_AI_STREAM=off + Accept SSE → BLOC JSON (stream:false provider, 0 SSE)', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    Object.assign(process.env, { HPP_AI_STREAM: 'off' })
    // impl bloc (réponse JSON classique NVIDIA stream:false)
    f.impl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'private/nvidia/nemotron-3.5-super-120b-a12b',
        choices: [{ message: { role: 'assistant', content: 'Réponse bloc complète.' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
      text: async () => '',
    })
    const res = await postChat('Résumé du jour', true)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    const j = (await res.json()) as { response: string; fallbackUsed: boolean; iaAvailable: boolean }
    expect(j.response).toBe('Réponse bloc complète.')
    expect(j.fallbackUsed).toBe(false)
    expect(j.iaAvailable).toBe(true)
    // le provider a bien été appelé en NON-streaming
    expect(f.calls).toHaveLength(1)
    const body = JSON.parse(f.calls[0].init.body!) as { stream: boolean }
    expect(body.stream).toBe(false)
  })

  it('fallback TRANSPARENT — provider KO (HTTP 503) → events fallback (rule-based complet) + done', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    nvStream([], { status: 503 })
    const res = await postChat('Top 5 clients', true)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const events = await readSseEvents(res)
    expect(events[0].event).toBe('open')
    const fb = events.find((e) => e.event === 'fallback')
    expect(fb).toBeDefined()
    const response = fb!.data.response as string
    expect(response.length).toBeGreaterThan(5)
    expect((fb!.data.suggestions as string[]).length).toBe(5)
    const done = events[events.length - 1]
    expect(done.data).toMatchObject({ fallbackUsed: true, iaAvailable: false, mode: 'stream' })
    // audit cohérent
    const audit = await db.auditLog.findFirst({ where: { actorId: admin.id, action: 'AI_CHAT_REQUEST' } })
    const meta = JSON.parse(audit!.meta!) as Record<string, unknown>
    expect(meta).toMatchObject({ fallbackUsed: true, iaAvailable: false, mode: 'stream' })
  })

  it('erreur À MI-FLUX — tokens partiels puis fallback rule-based complet (réponse toujours dispo)', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    nvStream([delta('partial '), delta('text '), 'data: [DONE]\n\n'], { errorAfter: 2 })
    const res = await postChat('Factures impayées', true)
    const events = await readSseEvents(res)
    const tokens = events.filter((e) => e.event === 'token')
    expect(tokens.length).toBeGreaterThan(0) // tokens partiels bien émis
    const fb = events.find((e) => e.event === 'fallback')
    expect(fb).toBeDefined()
    expect((fb!.data.response as string).length).toBeGreaterThan(5)
    const done = events[events.length - 1]
    expect(done.data).toMatchObject({ fallbackUsed: true, iaAvailable: false })
  })

  it('0 PII conservé EN STREAMING — payload LLM sans email/téléphone/adresse', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    nvStream([delta('ok'), 'data: [DONE]\n\n'])
    await postChat("Donne-moi l'email du client confidentiel", true)
    expect(f.calls).toHaveLength(1)
    const json = JSON.stringify(f.calls[0])
    expect(json).not.toContain('@')
    expect(json).not.toContain('+243998877665')
    expect(json).not.toContain('confidentiel.leak@example.com')
    expect(json).not.toContain('Avenue des Fuites')
    expect(json).toContain('clientsTotal') // le contexte agrégé numérique est bien transmis
  })

  it('rate limit 429 conservé EN SSE — 11e requête → JSON 429 (pas de stream)', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    for (let i = 0; i < 10; i++) expect(await checkRateLimit('ai-assistant', admin.id)).toBe(true)
    nvStream([delta('ok'), 'data: [DONE]\n\n'])
    const res = await postChat('question', true)
    expect(res.status).toBe(429)
    expect(res.headers.get('content-type')).toContain('application/json')
    const j = (await res.json()) as { error: string }
    expect(j.error).toContain('Trop de requêtes')
    expect(f.calls).toHaveLength(0) // pas d'appel provider
  })

  it('OPERATIONS → 403 (inchangé en streaming), 0 appel provider', async () => {
    const ops = await mkStaff('OPERATIONS')
    await loginAs(ops)
    const res = await postChat('Bonjour', true)
    expect(res.status).toBe(403)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(f.calls).toHaveLength(0)
    const audit = await db.auditLog.findFirst({ where: { actorId: ops.id, action: 'SCOPE_VIOLATION' } })
    expect(audit).not.toBeNull()
  })

  it('provider non configuré + Accept SSE → fallback transparent (filet 8D-3 intact)', async () => {
    const { admin } = await seedMinimal()
    await loginAs(admin)
    delete process.env.HPP_LLM_PROVIDER
    const res = await postChat('Expéditions en transit', true)
    expect(res.status).toBe(200)
    const events = await readSseEvents(res)
    const fb = events.find((e) => e.event === 'fallback')
    expect(fb).toBeDefined()
    expect((fb!.data.response as string).length).toBeGreaterThan(5)
    const done = events[events.length - 1]
    expect(done.data).toMatchObject({ fallbackUsed: true, iaAvailable: false })
    expect(f.calls).toHaveLength(0) // aucune requête réseau sans provider
  })
})

describe('8K-B2 — markdown sécurisé (P0-3.a, rendu react-dom/server)', () => {
  const MD = [
    '<script>alert(1)</script>',
    '',
    '**Gras** et *italique*',
    '',
    '| Col A | Col B |',
    '|---|---|',
    '| cellule 1 | cellule 2 |',
    '',
    '- liste un',
    '- liste deux',
    '',
    '[lien ok](https://example.com)',
    '[lien js](javascript:alert(1))',
    '![image](https://example.com/x.png)',
    '',
    '`code inline`',
    '',
    '```js',
    'const x = 1',
    '```',
  ].join('\n')

  it('XSS inerte — <script> rendu comme TEXTE, javascript: neutralisé, images désactivées', () => {
    const html = renderToStaticMarkup(createElement(MarkdownMessage, { content: MD }))
    // <script> JAMAIS rendu comme balise — échappé en texte
    expect(html).not.toContain('<script')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('alert(1)') // le texte est visible, inerte
    // javascript: neutralisé (urlTransform react-markdown)
    expect(html).not.toContain('javascript:')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('rel="noopener noreferrer nofollow"')
    expect(html).toContain('target="_blank"')
    // images désactivées — jamais de chargement
    expect(html).not.toContain('<img')
    expect(html).toContain('image désactivée')
  })

  it('markdown GFM rendu — gras, italique, listes, tableau, code blocks', () => {
    const html = renderToStaticMarkup(createElement(MarkdownMessage, { content: MD }))
    expect(html).toContain('<strong')
    expect(html).toContain('>Gras</strong>')
    expect(html).toContain('<em')
    expect(html).toContain('>italique</em>')
    expect(html).toContain('<ul')
    expect(html).toContain('<li')
    expect(html).toContain('>liste un</li>')
    expect(html).toContain('<table')
    expect(html).toContain('<th')
    expect(html).toContain('cellule 1')
    expect(html).toContain('<code')
    expect(html).toContain('const x = 1')
  })
})
