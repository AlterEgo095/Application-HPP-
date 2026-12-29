/**
 * Phase 8I — Provider LLM (Adapter Pattern) — audit 8I §6, D-P8-1 implémenté.
 *
 * Rôle : isoler l'appel au fournisseur LLM derrière un contrat unique
 * `complete()`. Remplacer de provider ne touche QUE ce fichier — l'assistant
 * (`hpp-ai-assistant.ts`), la route API et les tests restent inchangés.
 *
 * Décision direction 8I : NVIDIA NIM (remplace le plan Groq D-P8-1 initial —
 * clé fournie le 2026-12-28, modèle gratuit nemotron-3.5-super-vl-120b-a12b).
 * API OpenAI-compatible : https://integrate.api.nvidia.com/v1/chat/completions.
 *
 * Sécurité cardinale (§2 8D-3, préservée) : le provider ne voit QUE les
 * messages construits par buildAssistantContext (whitelist numérique 0 PII).
 * BACKEND ONLY — jamais importé côté client (comme z-ai-web-dev-sdk avant lui).
 *
 * Comportement en l'absence de provider (HPP_LLM_PROVIDER non configuré ou
 * NVIDIA_API_KEY absente) : `currentLlmProviderName()` retourne null et
 * `chatAssistant` bascule sur le fallback rule-based existant — filet 8D-3
 * intact, 0 régression, rollback = retirer la variable d'env.
 *
 * Connaissances mesurées en smoke réel 2026-12-28 (key validée) :
 *  - HTTP 200 · p50 ≈ 3 s · p95 ≈ 7 s (441 tokens de raisonnement, ≤ 15 s OK)
 *  - le modèle est un modèle de raisonnement : `reasoning_content` séparé du
 *    `content` ; d'éventuels blocs <think> inline sont strippés ;
 *  - `max_tokens` doit couvrir raisonnement + réponse (défaut 1500).
 */

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmCompleteOptions {
  timeoutMs?: number
  temperature?: number
  maxTokens?: number
}

export interface LlmCompletion {
  content: string
  provider: string
  model: string
  tokensIn: number
  tokensOut: number
}

export const NVIDIA_BASE_URL = process.env.HPP_NVIDIA_BASE_URL ?? 'https://integrate.api.nvidia.com/v1'
export const NVIDIA_DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b'
export const DEFAULT_TEMPERATURE = 0.3
export const DEFAULT_MAX_TOKENS = 1500

/** Blocs de raisonnement inline (certains Nemotron les émettent dans content). */
const THINK_RE = /<think>[\s\S]*?<\/think>/gi

/** Retire les blocs <think> et les balises fermantes orphelines d'un content. */
export function stripThinkBlocks(text: string): string {
  return text
    .replace(THINK_RE, '')
    .replace(/<\/?think>/gi, '')
    .trim()
}

/**
 * Provider actif de cette exécution — null = indisponible (fallback 8D-3).
 * Lecture à CHAQUE appel (testable : les tests stubbent process.env).
 */
export function currentLlmProviderName(): string | null {
  const p = (process.env.HPP_LLM_PROVIDER ?? '').trim().toLowerCase()
  if (p === 'nvidia' && process.env.NVIDIA_API_KEY) return 'nvidia'
  return null
}

interface NvidiaChoiceMessage {
  role?: string
  content?: string | null
  reasoning_content?: string | null
}

interface NvidiaResponse {
  model?: string
  choices?: { message?: NvidiaChoiceMessage }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

/**
 * Appel NVIDIA NIM (OpenAI-compatible) — throw sur toute anomalie :
 * clé absente, HTTP ≠ 200, timeout, réponse vide après strip. Le catch de
 * `chatAssistant` transforme toute erreur en fallback rule-based (HTTP 200,
 * réponse toujours disponible).
 */
export async function completeWithNvidia(messages: LlmMessage[], options: LlmCompleteOptions = {}): Promise<LlmCompletion> {
  const apiKey = process.env.NVIDIA_API_KEY
  if (!apiKey) throw new Error('NVIDIA_API_KEY absente')
  const model = process.env.HPP_NVIDIA_MODEL?.trim() || NVIDIA_DEFAULT_MODEL
  const timeoutMs = options.timeoutMs ?? 15_000
  const startedAt = Date.now()

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${NVIDIA_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? DEFAULT_TEMPERATURE,
        max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
        stream: false,
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`NVIDIA HTTP ${res.status}${body ? ` — ${body.slice(0, 200)}` : ''}`)
    }
    const data = (await res.json()) as NvidiaResponse
    const raw = data.choices?.[0]?.message?.content ?? ''
    const content = stripThinkBlocks(raw)
    if (!content) throw new Error('Réponse LLM vide (raisonnement consumé ou refus)')
    return {
      content,
      provider: 'nvidia',
      model: data.model ?? model,
      tokensIn: data.usage?.prompt_tokens ?? 0,
      tokensOut: data.usage?.completion_tokens ?? 0,
    }
  } finally {
    clearTimeout(timer)
    void startedAt
  }
}

/** Point d'entrée unique de l'assistant : dispatch par HPP_LLM_PROVIDER. */
export async function completeLlm(messages: LlmMessage[], options: LlmCompleteOptions = {}): Promise<LlmCompletion> {
  const name = currentLlmProviderName()
  if (name === 'nvidia') return completeWithNvidia(messages, options)
  throw new Error(`LLM provider indisponible (${name ?? 'aucun'})`)
}
