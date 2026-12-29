'use client'

/** Phase 8C — étape 2 du wizard : titre + contenu + canaux (D-P8C-3, IN_APP fixe). */
import { Checkbox } from '@/components/ui/checkbox'
import { CHANNEL_META } from './constants'
import type { MassChannel } from '@/lib/hpp-mass-message'

export interface ContentDraft {
  title: string
  content: string
  channels: MassChannel[]
}

export function ContentEditor({ draft, onChange }: { draft: ContentDraft; onChange: (d: ContentDraft) => void }) {
  const optional = (['PUSH', 'EMAIL'] as MassChannel[]).filter((c) => CHANNEL_META[c])
  return (
    <div className="space-y-3" data-testid="mm-content-editor">
      <div>
        <label htmlFor="mm-title" className="text-xs font-semibold text-slate-700">Titre</label>
        <input
          id="mm-title"
          data-testid="mm-title"
          value={draft.title}
          onChange={(e) => onChange({ ...draft, title: e.target.value.slice(0, 120) })}
          placeholder="Ex : Retard transitaire — mise à jour"
          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
        />
        <p className="mt-0.5 text-right text-[10px] text-slate-400">{draft.title.length}/120</p>
      </div>
      <div>
        <label htmlFor="mm-content" className="text-xs font-semibold text-slate-700">Message</label>
        <textarea
          id="mm-content"
          data-testid="mm-content"
          value={draft.content}
          onChange={(e) => onChange({ ...draft, content: e.target.value.slice(0, 4000) })}
          rows={6}
          placeholder="Rédigez le message qui sera envoyé à tous les destinataires…"
          className="mt-1 w-full resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
        />
        <p className="mt-0.5 text-right text-[10px] text-slate-400">{draft.content.length}/4000</p>
      </div>
      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
        <p className="text-xs font-semibold text-slate-700">Canaux de diffusion</p>
        {(['IN_APP'] as MassChannel[]).concat(optional).map((c) => {
          const meta = CHANNEL_META[c]
          const checked = draft.channels.includes(c)
          return (
            <label key={c} className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${meta.fixed ? 'bg-slate-50' : ''}`}>
              <Checkbox
                data-testid={`mm-chan-${c}`}
                checked={meta.fixed ? true : checked}
                disabled={meta.fixed}
                onCheckedChange={(v) => {
                  const next = v === true ? [...draft.channels, c] : draft.channels.filter((x) => x !== c)
                  onChange({ ...draft, channels: next })
                }}
                aria-label={meta.label}
              />
              <span className="text-sm font-semibold text-slate-800">{meta.label}</span>
              <span className="text-[10px] text-slate-500">· {meta.hint}</span>
            </label>
          )
        })}
      </div>
    </div>
  )
}
