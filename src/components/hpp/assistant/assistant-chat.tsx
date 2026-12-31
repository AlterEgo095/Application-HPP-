'use client'

/**
 * Phase 8D-3 (D-P8D-6=A) — <AssistantChat /> : chat IA pour l'équipe HPP.
 * Lazy-loaded par /gestion/assistant (dynamic ssr:false — contrainte bundle).
 * Phase 8K-B2 (P0-3) — markdown + streaming :
 * - Réponses assistant rendues en MARKDOWN sécurisé (MarkdownMessage :
 *   **gras**, *italique*, listes, tableaux GFM, code blocks — HTML brut jamais
 *   rendu, liens noopener noreferrer, images désactivées)
 * - STREAMING SSE (Accept: text/event-stream) : tokens affichés au fil de
 *   l'eau ; skeleton pendant le premier token (jamais de bloc vide)
 * - FALLBACK transparent : event `fallback` → réponse rule-based complète
 *   (remplace le contenu partiel) + toast « mode basique » ; kill switch
 *   serveur HPP_AI_STREAM=off → bloc JSON classique (mode non-streaming)
 * - Bouton « Copier » sur chaque réponse assistant
 * - 8D-3 préservé : bulles user/assistant + suggestions rapides (5 boutons
 *   ≥44px), historique SESSION en localStorage `hpp_assistant_history`
 *   (max 20 tours, 0 PII), sonde RBAC GET /chat au montage (403 → accès
 *   refusé OPERATIONS), erreurs → toast + question jamais perdue.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Bot, Copy, Send, Loader2, User, Sparkles } from 'lucide-react'
import { api } from '@/lib/hpp-client'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState } from '@/components/hpp/empty-state'
import { MarkdownMessage } from './markdown-message'

interface Turn {
  role: 'user' | 'assistant'
  content: string
  ts: number
}

const HISTORY_KEY = 'hpp_assistant_history'
const MAX_TURNS = 20

interface ChatResponse {
  response: string
  suggestions: string[]
  fallbackUsed: boolean
  iaAvailable: boolean
}

interface DoneMeta {
  fallbackUsed?: boolean
  iaAvailable?: boolean
  provider?: string
  model?: string
  durationMs?: number
  suggestions?: string[]
  mode?: string
}

function loadHistory(): Turn[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Turn[]
    return Array.isArray(parsed) ? parsed.slice(-MAX_TURNS) : []
  } catch {
    return []
  }
}

function saveHistory(turns: Turn[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(turns.slice(-MAX_TURNS)))
  } catch {
    // storage indisponible — historique session perdu, pas bloquant
  }
}

/** Parse un flux SSE (fetch POST) — onEvent pour chaque événement complet. */
async function readSse(res: Response, onEvent: (event: string, data: unknown) => void): Promise<void> {
  if (!res.body) throw new Error('Flux indisponible')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
    let sep: number
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const rawEvent = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)
      let event = 'message'
      let data = ''
      for (const line of rawEvent.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data += line.slice(5).trim()
      }
      if (!data) continue
      try {
        onEvent(event, JSON.parse(data) as Record<string, unknown>)
      } catch {
        /* garde-fou : événement illimité ignoré */
      }
    }
  }
}

function fallbackToast() {
  toast('Réponse générée hors IA (mode basique)', {
    description: 'Le streaming IA était indisponible — le mode rule-based fiable a répondu avec vos statistiques.',
  })
}

export default function AssistantChat() {
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [denied, setDenied] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [hydrated, setHydrated] = useState(false)
  // P0-3.b — streaming : texte au fil de l'eau + premier token reçu (skeleton)
  const [streamText, setStreamText] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setTurns(loadHistory())
    setHydrated(true)
    // Sonde RBAC : ADMIN + COMMERCIAL → ok ; OPERATIONS → 403 → écran refusé
    api<{ ok: boolean; suggestions: string[] }>('/api/gestion/assistant/chat')
      .then((d) => setSuggestions(d.suggestions))
      .catch(() => setDenied(true))
  }, [])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [turns, busy, streamText])

  /** Mode BLOC (8D-3 inchangé) — JSON classique. Retourne true = traité. */
  const sendBlock = useCallback(async (text: string, history: { role: 'user' | 'assistant'; content: string }[]): Promise<boolean> => {
    const r = await api<ChatResponse>('/api/gestion/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ message: text, history }),
    })
    setTurns((prev) => {
      const next = [...prev, { role: 'assistant' as const, content: r.response, ts: Date.now() }]
      saveHistory(next)
      return next
    })
    setSuggestions(r.suggestions)
    if (r.fallbackUsed) {
      toast('Réponse générée hors IA (mode dégradé)', {
        description: 'Les statistiques restent fiables — service IA momentanément indisponible.',
      })
    }
    return true
  }, [])

  /** Mode STREAMING SSE (P0-3.b). true = traité · false = bascule bloc · throw = erreur (429…). */
  const sendStream = useCallback(async (text: string, history: { role: 'user' | 'assistant'; content: string }[]): Promise<boolean> => {
    const res = await fetch('/api/gestion/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ message: text, history }),
    })
    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined') {
        window.location.href = '/login'
        return true
      }
      if (res.status === 429) {
        const d = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(d.error ?? 'Trop de requêtes. Réessayez dans une minute.')
      }
      return false // autre statut → bascule transparente vers le mode bloc
    }
    const ctype = res.headers.get('content-type') ?? ''
    if (!ctype.includes('text/event-stream')) {
      // Kill switch serveur (HPP_AI_STREAM=off) → bloc JSON (mode non-streaming)
      const r = (await res.json()) as ChatResponse
      setTurns((prev) => {
        const next = [...prev, { role: 'assistant' as const, content: r.response, ts: Date.now() }]
        saveHistory(next)
        return next
      })
      setSuggestions(r.suggestions)
      if (r.fallbackUsed) {
        toast('Réponse générée hors IA (mode dégradé)', {
          description: 'Les statistiques restent fiables — service IA momentanément indisponible.',
        })
      }
      return true
    }

    // Flux SSE : open → token* → (fallback) → done
    let finalText = ''
    let sawFallback = false
    let fluxInterrompu = false
    try {
      await readSse(res, (event, raw) => {
        const d = raw as { t?: string; response?: string; suggestions?: string[] } & DoneMeta
        if (event === 'token' && typeof d.t === 'string') {
          finalText += d.t
          setStreamText(finalText)
        } else if (event === 'fallback') {
          sawFallback = true
          if (typeof d.response === 'string') {
            finalText = d.response
            setStreamText(finalText)
          }
          if (Array.isArray(d.suggestions)) setSuggestions(d.suggestions)
        } else if (event === 'done') {
          if (Array.isArray(d.suggestions)) setSuggestions(d.suggestions)
          if (d.fallbackUsed) sawFallback = true
        }
      })
    } catch {
      // flux interrompu : contenu partiel conservé, sinon bascule bloc
      if (!finalText) return false
      fluxInterrompu = true
    }
    if (!finalText) return false // flux vide → bascule bloc

    setTurns((prev) => {
      const next = [...prev, { role: 'assistant' as const, content: finalText, ts: Date.now() }]
      saveHistory(next)
      return next
    })
    if (sawFallback) fallbackToast()
    else if (fluxInterrompu) {
      toast.warning('Flux interrompu — réponse partielle affichée', {
        description: 'Le streaming IA a été coupé en cours de route.',
      })
    }
    return true
  }, [])

  const send = useCallback(
    async (message: string) => {
      const text = message.trim()
      if (!text || busy) return
      setInput('')
      setBusy(true)
      setStreamText(null)
      const userTurn: Turn = { role: 'user', content: text, ts: Date.now() }
      setTurns((prev) => {
        const next = [...prev, userTurn]
        saveHistory(next)
        return next
      })
      try {
        const history = turns.slice(-10).map((t) => ({ role: t.role, content: t.content }))
        // P0-3.b : SSE d'abord ; false → bascule transparente bloc (8D-3)
        const handled = await sendStream(text, history)
        if (!handled) await sendBlock(text, history)
      } catch (e) {
        toast.error(apiErrorMessage((e as Error).message))
        setInput(text) // la question n'est jamais perdue
      } finally {
        setBusy(false)
        setStreamText(null)
      }
    },
    [busy, turns, sendStream, sendBlock],
  )

  function copyTurn(content: string) {
    navigator.clipboard
      ?.writeText(content)
      .then(() => toast.success('Réponse copiée dans le presse-papiers'))
      .catch(() => toast.error('Copie impossible'))
  }

  function clearHistory() {
    setTurns([])
    saveHistory([])
  }

  if (denied) {
    return (
      <EmptyState
        icon={Bot}
        title="Accès réservé"
        description="L'assistant IA est disponible pour les rôles ADMIN et COMMERCIAL uniquement."
      />
    )
  }

  return (
    <div className="flex flex-col" data-testid="assistant-chat">
      {/* Fil de discussion */}
      <div className="min-h-[50vh] space-y-3 pb-2" aria-live="polite">
        {!hydrated ? (
          <p className="text-sm text-slate-400">Chargement…</p>
        ) : turns.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
            <Sparkles className="mx-auto h-6 w-6 text-[#0B5FFF]" aria-hidden />
            <p className="mt-2 text-sm font-semibold text-slate-800">Posez une question sur votre activité</p>
            <p className="mt-1 text-xs text-slate-500">
              L&apos;assistant répond avec vos statistiques agrégées — jamais de données personnelles.
            </p>
          </div>
        ) : (
          turns.map((t, i) => (
            <div key={i} className={`flex items-start gap-2 ${t.role === 'user' ? 'justify-end' : ''}`} data-testid={`assistant-turn-${t.role}`}>
              {t.role === 'assistant' && (
                <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B5FFF]/10" aria-hidden>
                  <Bot className="h-4 w-4 text-[#0B5FFF]" />
                </span>
              )}
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                  t.role === 'user' ? 'whitespace-pre-wrap bg-[#0B5FFF] text-white' : 'border border-slate-200 bg-white text-slate-800'
                }`}
              >
                {t.role === 'assistant' ? (
                  <div className="flex items-start justify-between gap-2">
                    <MarkdownMessage content={t.content} />
                    <button
                      type="button"
                      onClick={() => copyTurn(t.content)}
                      className="mt-0.5 shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                      aria-label="Copier la réponse de l'assistant"
                      data-testid="assistant-copy"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                ) : (
                  t.content
                )}
              </div>
              {t.role === 'user' && (
                <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100" aria-hidden>
                  <User className="h-4 w-4 text-slate-500" />
                </span>
              )}
            </div>
          ))
        )}
        {/* P0-3.b — skeleton pendant le premier token (jamais de bloc vide) */}
        {busy && streamText === null && (
          <div className="flex items-start gap-2" data-testid="assistant-busy">
            <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B5FFF]/10" aria-hidden>
              <Bot className="h-4 w-4 text-[#0B5FFF]" />
            </span>
            <div className="max-w-[85%] rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm" data-testid="assistant-skeleton">
              <div className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-hidden />
                <span className="text-xs text-slate-500">L&apos;assistant réfléchit…</span>
              </div>
              <div className="mt-2.5 flex gap-1.5" aria-hidden>
                <span className="h-2 w-2 animate-bounce rounded-full bg-slate-300 [animation-delay:0ms]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-slate-300 [animation-delay:150ms]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-slate-300 [animation-delay:300ms]" />
              </div>
            </div>
          </div>
        )}
        {/* P0-3.b — bulle streaming : tokens rendus en markdown au fil de l'eau */}
        {busy && streamText !== null && (
          <div className="flex items-start gap-2" data-testid="assistant-streaming">
            <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B5FFF]/10" aria-hidden>
              <Bot className="h-4 w-4 text-[#0B5FFF]" />
            </span>
            <div className="max-w-[85%] rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-sm">
              <MarkdownMessage content={streamText} />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Suggestions rapides */}
      {suggestions.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2" role="group" aria-label="Suggestions rapides" data-testid="assistant-suggestions">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void send(s)}
              disabled={busy}
              className="min-h-[44px] rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B5FFF] transition-transform hover:bg-blue-50 active:scale-95 disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {/* Saisie */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void send(input)
        }}
        className="flex items-end gap-2"
      >
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(input)
            }
          }}
          placeholder="Votre question (Entrée pour envoyer)"
          aria-label="Message à l'assistant"
          rows={2}
          maxLength={2000}
          disabled={busy}
          className="min-h-[44px] flex-1 resize-none rounded-xl"
        />
        <Button
          type="submit"
          disabled={busy || !input.trim()}
          className="h-[44px] shrink-0 rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
          aria-label="Envoyer le message"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
        </Button>
      </form>

      {turns.length > 0 && (
        <button
          type="button"
          onClick={clearHistory}
          className="mt-2 self-start text-[11px] text-slate-400 hover:text-slate-600"
          aria-label="Effacer l'historique de la conversation"
        >
          Effacer l&apos;historique (session)
        </button>
      )}
    </div>
  )
}
