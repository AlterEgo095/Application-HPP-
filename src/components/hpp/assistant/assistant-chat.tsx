'use client'

/**
 * Phase 8D-3 (D-P8D-6=A) — <AssistantChat /> : chat IA pour l'équipe HPP.
 * Lazy-loaded par /gestion/assistant (dynamic ssr:false — contrainte bundle).
 * - Bulles user/assistant + suggestions rapides (5 boutons ≥44px)
 * - Historique SESSION en localStorage `hpp_assistant_history` (max 20 tours,
 *   contenus agrégés métier uniquement — AUCUNE PII : le serveur n'envoie
 *   jamais d'emails/téléphones dans les réponses, 0 PII au LLM)
 * - Sonde RBAC GET /chat au montage : 403 → écran accès refusé (OPERATIONS)
 * - Erreurs → toast + la dernière question reste dans l'input (jamais perdue)
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Bot, Send, Loader2, User, Sparkles } from 'lucide-react'
import { api } from '@/lib/hpp-client'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState } from '@/components/hpp/empty-state'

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

export default function AssistantChat() {
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [denied, setDenied] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [hydrated, setHydrated] = useState(false)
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
  }, [turns, busy])

  const send = useCallback(
    async (message: string) => {
      const text = message.trim()
      if (!text || busy) return
      setInput('')
      setBusy(true)
      const userTurn: Turn = { role: 'user', content: text, ts: Date.now() }
      setTurns((prev) => {
        const next = [...prev, userTurn]
        saveHistory(next)
        return next
      })
      try {
        const history = turns.slice(-10).map((t) => ({ role: t.role, content: t.content }))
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
          toast('Réponse générée hors IA (mode dégradé)', { description: 'Les statistiques restent fiables — service IA momentanément indisponible.' })
        }
      } catch (e) {
        toast.error(apiErrorMessage((e as Error).message))
        setInput(text) // la question n'est jamais perdue
      } finally {
        setBusy(false)
      }
    },
    [busy, turns],
  )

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
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                  t.role === 'user' ? 'bg-[#0B5FFF] text-white' : 'border border-slate-200 bg-white text-slate-800'
                }`}
              >
                {t.content}
              </div>
              {t.role === 'user' && (
                <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100" aria-hidden>
                  <User className="h-4 w-4 text-slate-500" />
                </span>
              )}
            </div>
          ))
        )}
        {busy && (
          <div className="flex items-center gap-2 text-xs text-slate-500" data-testid="assistant-busy">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> L&apos;assistant réfléchit…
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
