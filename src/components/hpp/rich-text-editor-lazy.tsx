'use client'

/**
 * Phase 8E (D-P8E-1) — wrapper lazy de l'éditeur riche TipTap.
 * Utiliser UNIQUEMENT ce module dans les pages : TipTap (+ ~200 KB) reste hors
 * des chunks initiaux — il est téléchargé à la demande quand l'éditeur monte.
 * ssr:false obligatoire (TipTap manipule le DOM dès la création d'instance).
 */
import dynamic from 'next/dynamic'
import type { RichTextEditorProps } from './rich-text-editor'

const RichTextEditorLazy = dynamic<RichTextEditorProps>(
  () => import('./rich-text-editor').then((m) => m.RichTextEditor),
  {
    ssr: false,
    loading: () => (
      <div
        className="min-h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-600 dark:bg-slate-900"
        role="status"
        aria-label="Chargement de l'éditeur"
        data-hpp-rich-editor-loading
      >
        <div className="mb-2 h-8 w-full rounded-lg bg-slate-100 dark:bg-slate-800" />
        <div className="h-4 w-3/4 rounded bg-slate-100 dark:bg-slate-800" />
      </div>
    ),
  },
)

export default RichTextEditorLazy
export type { RichTextEditorProps }
