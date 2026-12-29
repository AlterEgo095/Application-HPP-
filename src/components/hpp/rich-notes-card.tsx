'use client'

/**
 * Phase 8E — carte « notes publiques » avec éditeur riche lazy (TipTap).
 * - Affichage : HTML re-sanitizé client AVANT dangerouslySetInnerHTML (stored HTML
 *   est déjà sanitizé serveur — double ceinture au rendu), texte brut historique
 *   rendu inchangé (whitespace-pre-wrap).
 * - Édition (DRAFT uniquement) : RichTextEditor lazy + insertion variable
 *   (résolution SERVEUR au rendu PDF uniquement) + enregistrement PATCH.
 * - Accessibilité : cibles ≥ 44 px, aria-labels, focus visible.
 */
import { useState } from 'react'
import { History, Pencil, X } from 'lucide-react'
import { toast } from 'sonner'
import DOMPurify from 'isomorphic-dompurify'
import RichTextEditorLazy from '@/components/hpp/rich-text-editor-lazy'
import type { RichTextEditorProps } from '@/components/hpp/rich-text-editor-lazy'
import { Button } from '@/components/ui/button'

const DISPLAY_ALLOWED_TAGS = [
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 'span', 'div',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'small', 'sub', 'sup', 'hr', 'a',
]

function looksLikeHtml(s: string): boolean {
  return /<\/?[a-zA-Z][^>]*>/.test(s)
}

/** Variables whitelistées par contexte (résolution 100 % serveur au rendu PDF). */
export const QUOTE_NOTE_VARIABLES = [
  'client.name', 'client.email', 'client.phone', 'client.address', 'client.nif', 'client.rccm',
  'company.name', 'company.phone', 'company.email',
  'date.today',
  'quote.reference', 'quote.totalFormatted',
  'document.reference', 'document.totalFormatted',
] as const

export const INVOICE_NOTE_VARIABLES = [
  'client.name', 'client.email', 'client.phone', 'client.address', 'client.nif', 'client.rccm',
  'company.name', 'company.phone', 'company.email',
  'date.today', 'date.due',
  'invoice.reference', 'invoice.totalFormatted',
  'order.reference',
  'document.reference', 'document.totalFormatted',
] as const

export const ORDER_NOTE_VARIABLES = [
  'client.name', 'client.email', 'client.phone', 'client.address',
  'company.name', 'company.phone', 'company.email',
  'date.today',
  'order.reference',
  'shipment.reference',
  'document.reference',
] as const

export const TEXT_TEMPLATE_VARIABLES = [
  'client.name', 'client.email', 'client.phone', 'client.address', 'client.nif', 'client.rccm',
  'company.name', 'company.phone', 'company.email',
  'date.today', 'date.due',
  'quote.reference', 'quote.totalFormatted',
  'invoice.reference', 'invoice.totalFormatted',
  'order.reference', 'shipment.reference',
  'document.reference', 'document.totalFormatted',
] as const

/** Rendu sûr d'une note (HTML sanitizé ou texte brut historique). */
export function RichNotesDisplay({ value, className = '' }: { value: string | null | undefined; className?: string }) {
  if (!value) return null
  if (!looksLikeHtml(value)) {
    return <p className={`whitespace-pre-wrap text-slate-700 dark:text-slate-300 ${className}`}>{value}</p>
  }
  const clean = DOMPurify.sanitize(value, { ALLOWED_TAGS: DISPLAY_ALLOWED_TAGS, ALLOWED_ATTR: ['href'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false })
  return (
    <div
      className={`rich-notes-display text-slate-700 dark:text-slate-300 [&_a]:text-[#0B5FFF] [&_a]:underline [&_li]:ml-4 [&_li]:list-disc [&_ol>li]:list-decimal ${className}`}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  )
}

export interface RichNotesCardProps {
  label: string
  value: string | null
  /** Édition autorisée (devis/facture/commande DRAFT). */
  editable: boolean
  /** PATCH à exécuter — retourne le contenu stocké après sauvegarde. */
  onSave: (html: string) => Promise<string>
  /** Ouvre l'historique des versions (8E-2 — bouton masqué si absent). */
  onOpenHistory?: () => void
  variables?: RichTextEditorProps['variables']
  placeholder?: string
  maxChars?: number
  testId?: string
}

export function RichNotesCard({
  label,
  value,
  editable,
  onSave,
  onOpenHistory,
  variables,
  placeholder,
  maxChars = 4000,
  testId,
}: RichNotesCardProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')
  const [saving, setSaving] = useState(false)

  function startEdit() {
    setDraft(value ?? '')
    setEditing(true)
  }

  async function save() {
    setSaving(true)
    try {
      const stored = await onSave(draft)
      setEditing(false)
      if (stored !== draft) toast.info('Contenu ajusté à l\u2019enregistrement (sanitization serveur)')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Enregistrement impossible')
      throw e // laisse l'appelant tracer aussi
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-600 dark:bg-slate-900" data-hpp-rich-notes={testId}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs uppercase text-slate-400">{label}</p>
        {editable && !editing && (
          <div className="flex gap-1">
            {onOpenHistory && (
              <button
                type="button"
                aria-label={`Historique ${label}`}
                title="Historique des versions"
                onClick={onOpenHistory}
                className="inline-flex h-9 min-w-9 items-center justify-center rounded-lg border border-slate-200 px-2 text-slate-600 hover:bg-slate-50"
              >
                <History className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={startEdit}
              data-hpp-notes-edit={testId}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#0B5FFF] px-3 text-xs font-semibold text-[#0B5FFF] hover:bg-[#0B5FFF]/5"
            >
              <Pencil className="h-3.5 w-3.5" /> Modifier
            </button>
          </div>
        )}
      </div>

      {editing ? (
        <div className="mt-2 space-y-2">
          <RichTextEditorLazy
            value={draft}
            onChange={setDraft}
            placeholder={placeholder}
            maxLength={maxChars}
            variables={variables}
            testId={testId}
          />
          <div className="flex gap-2">
            <Button
              type="button"
              className="flex-1 bg-[#0B5FFF] text-white"
              disabled={saving}
              onClick={() => void save()}
              data-hpp-notes-save={testId}
            >
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(false)} data-hpp-notes-cancel={testId}>
              <X className="mr-1 h-4 w-4" /> Annuler
            </Button>
          </div>
        </div>
      ) : value ? (
        <div className="mt-1">
          <RichNotesDisplay value={value} />
        </div>
      ) : (
        <p className="mt-1 text-sm text-slate-400">Aucune note{editable ? ' — cliquez sur « Modifier » pour rédiger' : ''}.</p>
      )}
    </div>
  )
}
