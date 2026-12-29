'use client'

/**
 * Phase 8E (D-P8E-1) — éditeur riche TipTap. Composant LOURD : NE JAMAIS
 * l'importer directement dans une page — passer par `rich-text-editor-lazy.tsx`
 * (next/dynamic, ssr:false) pour préserver le budget bundle ≤ 250 KB gzip.
 *
 * Toolbar : gras, italique, listes (puces/numérotées), titres H2/H3, liens,
 * insertion de variable (whitelist), compteur de caractères.
 *
 * Sécurité (double ceinture) : le HTML émis est sanitizé côté client via
 * DOMPurify (même whitelist que le serveur) AVANT onChange — le serveur
 * re-sanitize systématiquement avant stockage DB (sanitizeRichText).
 * Les variables {{...}} sont insérées comme TEXTE BRUT — leur résolution
 * est 100 % serveur (rendu PDF) ; jamais côté client (anti-XSS).
 *
 * Accessibilité : aria-labels sur tous les boutons, cibles ≥ 44 px,
 * focus visible, placeholder FR.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import LinkExt from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import DOMPurify from 'isomorphic-dompurify'
import {
  Bold, Italic, Heading2, Heading3, List, ListOrdered, Link2, Link2Off, Braces, X, Sparkles, Wand2, Loader2,
} from 'lucide-react'
import { toast } from 'sonner'

/** Whitelist client — MIROIR de ALLOWED_TAGS (hpp-document-templates.ts, serveur). */
const CLIENT_ALLOWED_TAGS = [
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 'span', 'div',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'small', 'sub', 'sup', 'hr', 'a',
]
const CLIENT_ALLOWED_ATTR = ['href']

/** Sanitize client pré-save (seconde ceinture : le serveur re-sanitize toujours). */
function clientSanitize(html: string): string {
  return DOMPurify.sanitize(String(html ?? '').slice(0, 4000), {
    ALLOWED_TAGS: CLIENT_ALLOWED_TAGS,
    ALLOWED_ATTR: CLIENT_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    KEEP_CONTENT: true,
  })
}

/** Variables whitelistées pour le picker (résolution serveur uniquement). */
export const RICH_TEXT_VARIABLES: { name: string; label: string }[] = [
  { name: 'client.name', label: 'Nom du client' },
  { name: 'client.email', label: 'E-mail du client' },
  { name: 'client.phone', label: 'Téléphone du client' },
  { name: 'client.address', label: 'Adresse du client' },
  { name: 'client.nif', label: 'NIF du client' },
  { name: 'client.rccm', label: 'RCCM du client' },
  { name: 'company.name', label: 'Société' },
  { name: 'company.phone', label: 'Téléphone société' },
  { name: 'company.email', label: 'E-mail société' },
  { name: 'date.today', label: 'Date du jour' },
  { name: 'date.due', label: 'Date d\u2019échéance' },
  { name: 'document.reference', label: 'Référence du document' },
  { name: 'document.totalFormatted', label: 'Montant total' },
  { name: 'quote.reference', label: 'Référence devis' },
  { name: 'quote.totalFormatted', label: 'Montant devis' },
  { name: 'invoice.reference', label: 'Référence facture' },
  { name: 'invoice.totalFormatted', label: 'Montant facture' },
  { name: 'order.reference', label: 'Référence commande' },
  { name: 'shipment.reference', label: 'Référence expédition' },
]

export interface RichTextEditorProps {
  value: string // HTML sanitizé
  onChange: (html: string) => void
  placeholder?: string
  disabled?: boolean
  minLength?: number
  /** Affiche le compteur et borne la saisie (défaut 4000 = cap serveur B-9). */
  maxLength?: number
  /** Liste restreinte de variables (défaut : whitelist complète). */
  variables?: string[]
  /** Nom data-testid du conteneur (tests e2e). */
  testId?: string
}

const btnBase =
  'inline-flex h-11 min-w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5FFF] disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'

function ToolButton({
  active, label, onClick, children,
}: {
  active?: boolean
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onClick}
      className={`${btnBase} ${active ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#0B5FFF] dark:bg-[#0B5FFF]/30' : ''}`}
    >
      {children}
    </button>
  )
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'Rédigez les notes… ({{client.name}} sera remplacé au rendu PDF)',
  disabled = false,
  maxLength = 4000,
  variables,
  testId = 'rich-text-editor',
}: RichTextEditorProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  // Compteur initial : texte brut du HTML reçu (le composant monte UNE fois par
  // session d'édition — RichNotesCard le remonte à chaque « Modifier » ; les
  // mises à jour suivantes viennent de l'éditeur lui-même via onUpdate).
  const [plainLength, setPlainLength] = useState(() => String(value ?? '').replace(/<[^>]*>/g, '').length)

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: false, // LinkExt géré séparément (v3 : retiré du starter-kit)
      }),
      LinkExt.configure({
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
      }),
      Placeholder.configure({ placeholder }),
    ],
    content: value,
    editable: !disabled,
    onUpdate: ({ editor }) => {
      const clean = clientSanitize(editor.getHTML())
      setPlainLength(editor.getText().length)
      onChange(clean)
    },
  })

  useEffect(() => {
    if (editor) editor.setEditable(!disabled)
  }, [disabled, editor])

  const insertVariable = useCallback(
    (name: string) => {
      if (!editor) return
      editor.chain().focus().insertContent({ type: 'text', text: `{{${name}}}` }).run()
      setPickerOpen(false)
    },
    [editor],
  )

  const toggleLink = useCallback(() => {
    if (!editor) return
    if (editor.isActive('link')) {
      editor.chain().focus().unsetLink().run()
      return
    }
    const url = window.prompt('URL du lien (https://…)', 'https://')
    if (url === null) return
    const trimmed = url.trim()
    if (!trimmed || trimmed === 'https://') return
    if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
      window.alert('Lien invalide — l\u2019URL doit commencer par http:// ou https://')
      return
    }
    editor.chain().focus().setLink({ href: trimmed }).run()
  }, [editor])

  const pickerVars = useMemo(() => {
    if (!variables) return RICH_TEXT_VARIABLES
    const allowed = new Set(variables)
    return RICH_TEXT_VARIABLES.filter((v) => allowed.has(v.name))
  }, [variables])

  // ---------- Phase 8E-3 — Corriger / Reformuler avec IA ----------
  const [aiBusy, setAiBusy] = useState<'correct' | 'rephrase' | null>(null)

  const runAi = useCallback(
    async (kind: 'correct' | 'rephrase') => {
      if (!editor || aiBusy) return
      const { from, to, empty } = editor.state.selection
      const selected = empty ? null : editor.state.doc.textBetween(from, to, '\n')
      const text = (selected ?? editor.getText()).trim()
      if (!text) {
        toast.error('Aucun texte à corriger')
        return
      }
      setAiBusy(kind)
      try {
        const res = await fetch(`/api/gestion/ai/${kind}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: text.slice(0, 4000) }),
        })
        if (res.status === 403) {
          toast.error('Assistant IA réservé aux comptes ADMIN et COMMERCIAL')
          return
        }
        if (res.status === 429) {
          toast.error('Limite de 10 corrections/minute atteinte — réessayez dans un instant')
          return
        }
        if (!res.ok) {
          toast.error('Correction indisponible — réessayer plus tard')
          return
        }
        const data = (await res.json()) as { corrected?: string; fallbackUsed?: boolean; changes?: number }
        const corrected = String(data.corrected ?? '').trim()
        if (!corrected) {
          toast.error('Correction indisponible — réessayer plus tard')
          return
        }
        if (selected) {
          // remplace la sélection — les sauts de ligne deviennent des espaces
          editor.chain().focus().insertContentAt({ from, to }, { type: 'text', text: corrected.replace(/\n+/g, ' ') }).run()
        } else {
          // remplace tout le contenu (paragraphes depuis les \n)
          const paragraphs = corrected
            .split(/\n+/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
          editor.commands.setContent({
            type: 'doc',
            content: paragraphs.length > 0 ? paragraphs : [{ type: 'paragraph' }],
          })
        }
        if (data.fallbackUsed) toast.info('Corrigé (mode basique)')
        else toast.success(kind === 'rephrase' ? 'Reformulé' : 'Corrigé')
      } catch {
        toast.error('Correction indisponible — réessayer plus tard')
      } finally {
        setAiBusy(null)
      }
    },
    [editor, aiBusy],
  )

  const overLimit = plainLength > maxLength

  return (
    <div className="rich-text-editor rounded-2xl border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-900" data-hpp-rich-editor={testId}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 p-2 dark:border-slate-600" role="toolbar" aria-label="Mise en forme du texte">
        <ToolButton active={editor?.isActive('bold') ?? false} label="Gras" onClick={() => editor?.chain().focus().toggleBold().run()}>
          <Bold className="h-4 w-4" />
        </ToolButton>
        <ToolButton active={editor?.isActive('italic') ?? false} label="Italique" onClick={() => editor?.chain().focus().toggleItalic().run()}>
          <Italic className="h-4 w-4" />
        </ToolButton>
        <ToolButton active={(editor?.isActive('heading') && editor?.getAttributes('heading').level === 2) ?? false} label="Titre H2" onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>
          <Heading2 className="h-4 w-4" />
        </ToolButton>
        <ToolButton active={(editor?.isActive('heading') && editor?.getAttributes('heading').level === 3) ?? false} label="Titre H3" onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}>
          <Heading3 className="h-4 w-4" />
        </ToolButton>
        <ToolButton active={editor?.isActive('bulletList') ?? false} label="Liste à puces" onClick={() => editor?.chain().focus().toggleBulletList().run()}>
          <List className="h-4 w-4" />
        </ToolButton>
        <ToolButton active={editor?.isActive('orderedList') ?? false} label="Liste numérotée" onClick={() => editor?.chain().focus().toggleOrderedList().run()}>
          <ListOrdered className="h-4 w-4" />
        </ToolButton>
        <ToolButton active={editor?.isActive('link') ?? false} label={editor?.isActive('link') ? 'Retirer le lien' : 'Insérer un lien'} onClick={toggleLink}>
          {editor?.isActive('link') ? <Link2Off className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
        </ToolButton>

        {/* Picker de variables */}
        <div className="relative">
          <button
            type="button"
            aria-label="Insérer une variable"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((v) => !v)}
            className={`${btnBase} ${pickerOpen ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#0B5FFF]' : ''}`}
          >
            {pickerOpen ? <X className="h-4 w-4" /> : <Braces className="h-4 w-4" />}
            <span className="ml-1 hidden text-xs font-semibold sm:inline">Variable</span>
          </button>
          {pickerOpen && (
            <div
              className="absolute left-0 top-12 z-30 max-h-72 w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-600 dark:bg-slate-800"
              role="menu"
              aria-label="Variables disponibles"
            >
              {pickerVars.length === 0 ? (
                <p className="p-3 text-xs text-slate-500">Aucune variable disponible</p>
              ) : (
                pickerVars.map((v) => (
                  <button
                    key={v.name}
                    type="button"
                    role="menuitem"
                    onClick={() => insertVariable(v.name)}
                    className="flex w-full flex-col items-start rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <code className="text-xs font-semibold text-[#0B5FFF]">{'{{' + v.name + '}}'}</code>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{v.label}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Phase 8E-3 — Corriger / Reformuler avec IA (sélection ou texte entier) */}
        <button
          type="button"
          aria-label="Corriger avec IA"
          title="Corriger avec IA"
          disabled={aiBusy !== null}
          onClick={() => void runAi('correct')}
          className={`${btnBase} border-emerald-200 text-emerald-700 hover:bg-emerald-50`}
          data-hpp-ai-correct
        >
          {aiBusy === 'correct' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          <span className="ml-1 hidden text-xs font-semibold sm:inline">Corriger</span>
        </button>
        <button
          type="button"
          aria-label="Reformuler avec IA"
          title="Reformuler avec IA"
          disabled={aiBusy !== null}
          onClick={() => void runAi('rephrase')}
          className={`${btnBase} border-amber-200 text-amber-700 hover:bg-amber-50`}
          data-hpp-ai-rephrase
        >
          {aiBusy === 'rephrase' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
          <span className="ml-1 hidden text-xs font-semibold sm:inline">Reformuler</span>
        </button>

        <span className="ml-auto pr-1 text-[11px] tabular-nums text-slate-400" aria-live="polite">
          {plainLength}/{maxLength}
        </span>
      </div>

      {/* Zone d'édition */}
      <EditorContent
        editor={editor}
        className={`prose-hpp max-h-96 min-h-32 overflow-y-auto px-3 py-2 text-sm text-slate-800 dark:text-slate-200 ${overLimit ? 'ring-1 ring-inset ring-red-400' : ''}`}
        aria-label="Éditeur de texte enrichi"
      />

      {overLimit && (
        <p className="border-t border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
          Contenu trop long — le serveur tronquera à {maxLength} caractères.
        </p>
      )}
    </div>
  )
}
