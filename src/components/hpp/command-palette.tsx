'use client'

/**
 * Phase 8G-2 (restauration) — Palette de recherche globale ⌘K.
 *
 * Ouverture : événement window `hpp:open-palette` (CustomEvent — bouton loupe
 * de l'AppHeader) ou raccourci Ctrl/⌘+K. Fermeture : Escape / clic overlay /
 * sélection d'un résultat.
 *
 * Requête : debounce 300 ms, minimum 2 caractères, AbortController sur la
 * requête précédente. Historique : 5 dernières requêtes DISTINCTES réussies
 * en localStorage `hpp_search_history` (chaînes de requête uniquement — aucune
 * PII, note sécurité 8G), affiché quand la saisie est vide.
 *
 * Composants shadcn `src/components/ui/command.tsx` (aucune nouvelle dépendance).
 * shouldFilter={false} : le filtrage est fait côté serveur (RBAC + SQL) — cmdk
 * ne doit pas masquer les résultats (ex. trackingId ≠ numéro affiché).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Boxes,
  Clock,
  Container,
  FileText,
  LoaderCircle,
  Package,
  Receipt,
  StickyNote,
  Users,
  type LucideIcon,
} from 'lucide-react'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/hpp-client'
import type { SearchResultGroup } from '@/lib/hpp-search'

const HISTORY_KEY = 'hpp_search_history'
const HISTORY_MAX = 5
const MIN_CHARS = 2
const DEBOUNCE_MS = 300

const CATEGORY_LABELS: Record<string, string> = {
  clients: 'Clients',
  quotes: 'Devis',
  invoices: 'Factures',
  shipments: 'Colis',
  containers: 'Conteneurs',
  groups: 'Groupages',
  notes: 'Notes',
}

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  clients: Users,
  quotes: FileText,
  invoices: Receipt,
  shipments: Package,
  containers: Container,
  groups: Boxes,
  notes: StickyNote,
}

interface SearchResponse {
  groups?: SearchResultGroup[]
}

function readHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is string => typeof x === 'string').slice(0, HISTORY_MAX)
  } catch {
    return []
  }
}

function pushHistory(query: string): string[] {
  const next = [query, ...readHistory().filter((h) => h !== query)].slice(0, HISTORY_MAX)
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {
    // localStorage indisponible (navigation privée) — historique session only.
  }
  return next
}

export default function CommandPalette() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [groups, setGroups] = useState<SearchResultGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  const abortRef = useRef<AbortController | null>(null)

  // Ouverture propre : reset saisie/résultats + refresh historique (chaînes
  // seules — jamais de PII). Les set y sont appelés depuis des callbacks
  // d'événements (jamais synchrones dans un corps d'effet).
  const openPalette = useCallback(() => {
    setQuery('')
    setGroups([])
    setHistory(readHistory())
    setLoading(false)
    setOpen(true)
  }, [])

  // Ouverture : événement `hpp:open-palette` (AppHeader) + raccourci Ctrl/⌘+K.
  useEffect(() => {
    const onOpenPalette = () => openPalette()
    const onToggle = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (open) setOpen(false)
        else openPalette()
      }
    }
    window.addEventListener('hpp:open-palette', onOpenPalette)
    window.addEventListener('keydown', onToggle)
    return () => {
      window.removeEventListener('hpp:open-palette', onOpenPalette)
      window.removeEventListener('keydown', onToggle)
    }
  }, [open, openPalette])

  // Saisie (event handler) : le spinner est posé ici — jamais de setState
  // synchrone dans le corps d'effet (react-hooks/set-state-in-effect).
  const handleInput = useCallback((v: string) => {
    setQuery(v)
    if (v.trim().length >= MIN_CHARS) setLoading(true)
  }, [])

  // Recherche debouncée + abortable ; l'historique n'enregistre que les
  // réponses HTTP réussies (requêtes DISTINCTES, max 5, chaînes seules).
  // Tous les setState sont dans des callbacks asynchrones (setTimeout/promesse).
  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    abortRef.current?.abort()
    if (trimmed.length < MIN_CHARS) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const timer = setTimeout(() => {
      api<SearchResponse>(`/api/gestion/search?q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal })
        .then((data) => {
          if (ctrl.signal.aborted) return
          setGroups(data.groups ?? [])
          setHistory(pushHistory(trimmed))
          setLoading(false)
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return
          console.error('[palette] recherche échouée', err)
          setGroups([])
          setLoading(false)
        })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [query, open])

  const onSelect = useCallback(
    (href: string) => {
      setOpen(false)
      router.push(href)
    },
    [router],
  )

  const trimmed = query.trim()
  const showHistory = trimmed.length < MIN_CHARS && history.length > 0

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogHeader className="sr-only">
        <DialogTitle>Recherche globale</DialogTitle>
        <DialogDescription>Rechercher clients, devis, factures, colis, conteneurs, groupages et notes.</DialogDescription>
      </DialogHeader>
      <DialogContent className="overflow-hidden p-0" showCloseButton={true}>
        <Command shouldFilter={false} className="**:data-[slot=command-input-wrapper]:h-12 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group]]:px-2 [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5">
          <CommandInput
            value={query}
            onValueChange={handleInput}
            placeholder="Rechercher (clients, devis, colis…)"
            aria-label="Rechercher"
            data-testid="palette-input"
          />
          <CommandList data-testid="command-palette" className="max-h-80 overflow-y-auto">
            {loading && trimmed.length >= MIN_CHARS && (
              <div data-testid="palette-loading" className="flex items-center justify-center gap-2 py-6 text-sm text-slate-500">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                <span>Recherche…</span>
              </div>
            )}
            {showHistory && (
              <CommandGroup heading="Recherches récentes" data-testid="palette-history">
                {history.map((h) => (
                  <CommandItem key={h} value={`history-${h}`} onSelect={() => handleInput(h)}>
                    <Clock className="text-slate-400" aria-hidden />
                    <span className="truncate">{h}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {trimmed.length === 1 && !loading && (
              <div className="px-4 py-3 text-xs text-slate-500">Saisissez au moins 2 caractères pour lancer la recherche.</div>
            )}
            {trimmed.length >= MIN_CHARS &&
              groups.map((group) => {
                const Icon = CATEGORY_ICONS[group.category] ?? Package
                const label = CATEGORY_LABELS[group.category] ?? group.category
                return (
                  <CommandGroup key={group.category} heading={label}>
                    {group.items.map((item) => (
                      <CommandItem key={`${group.category}-${item.id}`} value={`${item.label} ${item.meta ?? ''}`} onSelect={() => onSelect(item.href)}>
                        <Icon className="text-slate-400" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.meta && <span className="ml-auto hidden shrink-0 text-xs text-slate-400 sm:block">{item.meta}</span>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )
              })}
            {trimmed.length >= MIN_CHARS && !loading && groups.length === 0 && (
              <CommandEmpty data-testid="palette-empty">Aucun résultat</CommandEmpty>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
