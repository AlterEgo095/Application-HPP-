/**
 * Phase 8I — tests du provider LLM (hpp-llm-provider.ts, Adapter Pattern).
 * Couvre : sélection provider par env, strip <think>, succès NVIDIA (fetch
 * stub — JAMAIS d'appel réseau réel), auth Bearer, body (model, temperature
 * 0.3, max_tokens), erreurs HTTP 401/429/5xx, timeout AbortController,
 * réponse vide après strip, dispatch completeLlm.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface FetchCall {
  url: string
  init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }
}

const f = vi.hoisted(() => ({
  calls: [] as FetchCall[],
  impl: null as null | ((url: string, init: FetchCall['init']) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> }>),
}))

function fakeFetch(url: string | URL, init: FetchCall['init'] = {}) {
  f.calls.push({ url: String(url), init: init as FetchCall['init'] })
  if (!f.impl) throw new Error('fetch stub non configuré pour ce test')
  return f.impl(String(url), init)
}

function nvidiaOk(content: string, model = 'private/nvidia/nemotron-3.5-super-120b-a12b') {
  f.impl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      model,
      choices: [{ message: { role: 'assistant', content, reasoning_content: 'raisonnement interne' } }],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    }),
    text: async () => '',
  })
}

function withProviderEnv() {
  Object.assign(process.env, { HPP_LLM_PROVIDER: 'nvidia', NVIDIA_API_KEY: 'nvapi-TEST-KEY-UNIT' })
  delete process.env.HPP_NVIDIA_MODEL
  delete process.env.HPP_NVIDIA_BASE_URL
}

beforeEach(() => {
  f.calls = []
  f.impl = null
  withProviderEnv()
  vi.stubGlobal('fetch', fakeFetch)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete process.env.HPP_LLM_PROVIDER
  delete process.env.NVIDIA_API_KEY
  delete process.env.HPP_NVIDIA_MODEL
  delete process.env.HPP_NVIDIA_BASE_URL
})

const MESSAGES = [
  { role: 'system' as const, content: 'Prompt système HPP.' },
  { role: 'user' as const, content: 'Résumé du jour' },
]

describe('currentLlmProviderName — sélection par env', () => {
  it('null sans env (fallback rule-based — filet 8D-3)', async () => {
    delete process.env.HPP_LLM_PROVIDER
    delete process.env.NVIDIA_API_KEY
    const { currentLlmProviderName } = await import('@/lib/hpp-llm-provider')
    expect(currentLlmProviderName()).toBeNull()
  })

  it('null si provider configuré mais clé absente (sécurité)', async () => {
    delete process.env.NVIDIA_API_KEY
    const { currentLlmProviderName } = await import('@/lib/hpp-llm-provider')
    expect(currentLlmProviderName()).toBeNull()
  })

  it("'nvidia' si HPP_LLM_PROVIDER=nvidia + NVIDIA_API_KEY", async () => {
    const { currentLlmProviderName } = await import('@/lib/hpp-llm-provider')
    expect(currentLlmProviderName()).toBe('nvidia')
  })

  it('null pour un provider inconnu (jamais de provider silencieux)', async () => {
    Object.assign(process.env, { HPP_LLM_PROVIDER: 'mystique', NVIDIA_API_KEY: 'k' })
    const { currentLlmProviderName } = await import('@/lib/hpp-llm-provider')
    expect(currentLlmProviderName()).toBeNull()
  })
})

describe('stripThinkBlocks — raisonnement inline Nemotron', () => {
  it("retire le bloc <think>…</think> et ne garde que la réponse", async () => {
    const { stripThinkBlocks } = await import('@/lib/hpp-llm-provider')
    expect(stripThinkBlocks('<think>Je calcule…</think> Réponse propre.')).toBe('Réponse propre.')
  })

  it("retire une balise orpheline </think> (modèle mal fermé)", async () => {
    const { stripThinkBlocks } = await import('@/lib/hpp-llm-provider')
    expect(stripThinkBlocks('</think>Réponse directe')).toBe('Réponse directe')
  })
})

describe('completeWithNvidia — contrat OpenAI-compatible (fetch stub)', () => {
  it('succès → content + provider/model/tokens (reasoning_content ignoré)', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    nvidiaOk('CA du mois : 12 450,5 USD.')
    const r = await completeWithNvidia(MESSAGES, { timeoutMs: 1000 })
    expect(r.content).toBe('CA du mois : 12 450,5 USD.')
    expect(r.provider).toBe('nvidia')
    expect(r.model).toContain('nemotron')
    expect(r.tokensIn).toBe(100)
    expect(r.tokensOut).toBe(50)
  })

  it('URL + Authorization Bearer + Content-Type (jamais la clé dans l’URL)', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    nvidiaOk('ok')
    await completeWithNvidia(MESSAGES, { timeoutMs: 1000 })
    expect(f.calls).toHaveLength(1)
    const call = f.calls[0]
    expect(call.url).toBe('https://integrate.api.nvidia.com/v1/chat/completions')
    expect(call.init.method).toBe('POST')
    expect(call.init.headers?.Authorization).toBe('Bearer nvapi-TEST-KEY-UNIT')
    expect(call.init.headers?.['Content-Type']).toBe('application/json')
    expect(call.url).not.toContain('nvapi')
  })

  it('body — model configuré, temperature 0.3, max_tokens 1500, stream false', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    nvidiaOk('ok')
    await completeWithNvidia(MESSAGES, { timeoutMs: 1000 })
    const body = JSON.parse(f.calls[0].init.body!) as Record<string, unknown>
    expect(body.model).toBe('nvidia/nemotron-3.5-super-vl-120b-a12b')
    expect(body.temperature).toBe(0.3)
    expect(body.max_tokens).toBe(1500)
    expect(body.stream).toBe(false)
    expect(body.messages).toEqual(MESSAGES)
  })

  it("model overridable via HPP_NVIDIA_MODEL", async () => {
    Object.assign(process.env, { HPP_NVIDIA_MODEL: 'nvidia/autre-modèle' })
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    f.impl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'ok' } }], usage: {} }),
      text: async () => '',
    })
    await completeWithNvidia(MESSAGES, { timeoutMs: 1000 })
    expect((JSON.parse(f.calls[0].init.body!) as Record<string, unknown>).model).toBe('nvidia/autre-modèle')
  })

  it('content contenant <think> inline → strippé du résultat', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    nvidiaOk('<think>calcul interne</think>2 impayées, 1 en retard.')
    const r = await completeWithNvidia(MESSAGES, { timeoutMs: 1000 })
    expect(r.content).toBe('2 impayées, 1 en retard.')
  })

  it('HTTP 401 (clé invalide) → throw → le fallback de chatAssistant prend le relais', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    f.impl = async () => ({ ok: false, status: 401, json: async () => ({}), text: async () => '{"detail":"Invalid API key"}' })
    await expect(completeWithNvidia(MESSAGES, { timeoutMs: 1000 })).rejects.toThrow(/NVIDIA HTTP 401/)
  })

  it('HTTP 429 (rate limit provider) → throw', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    f.impl = async () => ({ ok: false, status: 429, json: async () => ({}), text: async () => '' })
    await expect(completeWithNvidia(MESSAGES, { timeoutMs: 1000 })).rejects.toThrow(/NVIDIA HTTP 429/)
  })

  it('HTTP 500 → throw', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    f.impl = async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => 'boom' })
    await expect(completeWithNvidia(MESSAGES, { timeoutMs: 1000 })).rejects.toThrow(/NVIDIA HTTP 500/)
  })

  it('content vide après strip (reasoning consumé) → throw (fallback)', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    f.impl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '', reasoning_content: 'raisonnement seulement' } }], usage: {} }),
      text: async () => '',
    })
    await expect(completeWithNvidia(MESSAGES, { timeoutMs: 1000 })).rejects.toThrow(/Réponse LLM vide/)
  })

  it('timeout (fetch qui pend + abort) → throw (réponse toujours disponible via fallback)', async () => {
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    f.impl = (_url, init) =>
      new Promise((_, rej) => {
        init.signal?.addEventListener('abort', () => rej(new Error('This operation was aborted')))
      })
    await expect(completeWithNvidia(MESSAGES, { timeoutMs: 60 })).rejects.toThrow()
  })

  it('clé absente → throw immédiat sans appel réseau', async () => {
    delete process.env.NVIDIA_API_KEY
    const { completeWithNvidia } = await import('@/lib/hpp-llm-provider')
    await expect(completeWithNvidia(MESSAGES, { timeoutMs: 1000 })).rejects.toThrow(/NVIDIA_API_KEY absente/)
    expect(f.calls).toHaveLength(0)
  })
})

describe('completeLlm — dispatch', () => {
  it('provider non configuré → throw explicite (jamais de provider silencieux)', async () => {
    delete process.env.HPP_LLM_PROVIDER
    const { completeLlm } = await import('@/lib/hpp-llm-provider')
    await expect(completeLlm(MESSAGES, { timeoutMs: 100 })).rejects.toThrow(/indisponible/)
    expect(f.calls).toHaveLength(0)
  })

  it('dispatch nvidia → passe au provider configuré', async () => {
    const { completeLlm } = await import('@/lib/hpp-llm-provider')
    nvidiaOk('dispatch ok')
    const r = await completeLlm(MESSAGES, { timeoutMs: 1000 })
    expect(r.content).toBe('dispatch ok')
    expect(f.calls).toHaveLength(1)
  })
})
