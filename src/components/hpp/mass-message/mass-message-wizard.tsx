'use client'

/** Phase 8C — wizard 4 étapes : catégorie → contenu → cible → confirmation.
 *  Interdits appliqués : preview obligatoire avant send, expectedCount re-check serveur. */
import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/hpp-client'
import { CategoryPicker } from './category-picker'
import { ContentEditor, type ContentDraft } from './content-editor'
import { TargetSelector, type TargetSelection } from './target-selector'
import { RecipientPreview } from './recipient-preview'
import { SendConfirmationDialog } from './send-confirmation-dialog'
import { CATEGORY_META } from './constants'
import type { MassCategory, MassPreview } from '@/lib/hpp-mass-message'

type PreviewPayload = { ok: true; preview: MassPreview } | { ok: false; error: string; code?: string }

const STEP_TITLES = ['Catégorie', 'Contenu', 'Cible', 'Confirmation'] as const

export function MassMessageWizard() {
  const router = useRouter()
  const [step, setStep] = useState(1)
  const [category, setCategory] = useState<MassCategory | null>(null)
  const [content, setContent] = useState<ContentDraft>({ title: '', content: '', channels: ['IN_APP'] })
  const [target, setTarget] = useState<TargetSelection>({ targetType: null, targetData: {} })
  const [preview, setPreview] = useState<MassPreview | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [sending, setSending] = useState(false)

  const canNext =
    (step === 1 && category !== null) ||
    (step === 2 && content.title.trim().length >= 3 && content.content.trim().length >= 1 && content.channels.length >= 1) ||
    (step === 3 && target.targetType !== null && target.targetType !== 'TAG' && target.targetType !== 'GROUP' && target.targetType !== 'CUSTOM_LIST') ||
    (step === 3 && target.targetType === 'TAG' && String(target.targetData.tag ?? '').trim() !== '') ||
    (step === 3 && target.targetType === 'GROUP' && String(target.targetData.listId ?? '').trim() !== '') ||
    (step === 3 && target.targetType === 'CUSTOM_LIST' && Array.isArray(target.targetData.clientIds) && (target.targetData.clientIds as string[]).length > 0)

  const runPreview = useCallback(async (): Promise<MassPreview | null> => {
    if (!category) return null
    setPreviewing(true)
    try {
      const res = await api<PreviewPayload>('/api/gestion/messages-bulk/preview', {
        method: 'POST',
        body: JSON.stringify({ category, title: content.title.trim(), content: content.content.trim(), channels: content.channels, targetType: target.targetType, targetData: target.targetData }),
      })
      if (!res.ok) {
        toast.error('Preview impossible', { description: res.error })
        return null
      }
      setPreview(res.preview)
      return res.preview
    } catch (e) {
      toast.error('Preview impossible', { description: e instanceof Error ? e.message : '' })
      return null
    } finally {
      setPreviewing(false)
    }
  }, [category, content, target])

  function next() {
    if (step === 3) {
      // Passage à la confirmation : preview obligatoire (count + sample)
      void runPreview().then((p) => {
        if (p) setStep(4)
      })
      return
    }
    setStep((s) => Math.min(4, s + 1))
  }

  async function confirmSend() {
    if (!category || !preview) return
    setSending(true)
    try {
      const res = await api<{ ok: true; result: { reference: string; recipientCount: number } } | { ok: false; error: string; code?: string }>(
        '/api/gestion/messages-bulk/send',
        {
          method: 'POST',
          body: JSON.stringify({
            category,
            title: content.title.trim(),
            content: content.content.trim(),
            channels: content.channels,
            targetType: target.targetType,
            targetData: target.targetData,
            expectedCount: preview.total,
          }),
        },
      )
      if (!res.ok) {
        toast.error(res.code === 'COUNT_DRIFT' ? 'La cible a changé — relancez la preview' : 'Envoi refusé', { description: res.error })
        if (res.code === 'COUNT_DRIFT') {
          setConfirmOpen(false)
          setStep(3)
        }
        return
      }
      toast.success(`Message ${res.result.reference} envoyé`, { description: `${res.result.recipientCount} destinataire(s) notifié(s)` })
      router.push('/gestion/messages-bulk')
    } catch (e) {
      toast.error('Envoi impossible', { description: e instanceof Error ? e.message : '' })
    } finally {
      setSending(false)
      setConfirmOpen(false)
    }
  }

  return (
    <div className="space-y-3">
      {/* Stepper */}
      <ol className="flex items-center gap-1" aria-label="Étapes du wizard">
        {STEP_TITLES.map((t, i) => {
          const n = i + 1
          const active = step === n
          const done = step > n
          return (
            <li key={t} className="flex flex-1 items-center gap-1">
              <span
                data-testid={`mm-step-${n}`}
                aria-current={active ? 'step' : undefined}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${
                  active ? 'bg-[#0B5FFF] text-white' : done ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'
                }`}
              >
                {n}
              </span>
              <span className={`truncate text-[10px] font-semibold ${active ? 'text-slate-900' : 'text-slate-400'}`}>{t}</span>
              {n < 4 && <span className={`h-0.5 flex-1 rounded ${done ? 'bg-emerald-500' : 'bg-slate-200'}`} aria-hidden />}
            </li>
          )
        })}
      </ol>

      {step === 1 && (
        <section aria-label="Choix de la catégorie">
          <CategoryPicker value={category} onChange={setCategory} />
        </section>
      )}

      {step === 2 && (
        <section aria-label="Rédaction du contenu">
          <ContentEditor draft={content} onChange={setContent} />
        </section>
      )}

      {step === 3 && (
        <section aria-label="Choix de la cible">
          <TargetSelector selection={target} onChange={setTarget} />
        </section>
      )}

      {step === 4 && category && (
        <section aria-label="Confirmation" className="space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: `${CATEGORY_META[category].color}18`, color: CATEGORY_META[category].color }}>
                {CATEGORY_META[category].label}
              </span>
              <span className="text-[10px] text-slate-400">{content.channels.map((c) => c).join(' + ')}</span>
            </div>
            <p className="mt-1.5 text-sm font-bold text-slate-900">{content.title}</p>
            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{content.content}</p>
          </div>
          <RecipientPreview preview={preview} category={category} loading={previewing} />
        </section>
      )}

      {/* Navigation */}
      <div className="flex items-center gap-2 pb-2">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          disabled={step === 1 || previewing}
          data-testid="mm-back"
          className="flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-600 disabled:opacity-40"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Retour
        </button>
        {step < 4 ? (
          <button
            type="button"
            onClick={next}
            disabled={!canNext || previewing}
            data-testid="mm-next"
            className="ml-auto flex items-center gap-1.5 rounded-xl bg-[#0B5FFF] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {step === 3 && previewing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {step === 3 ? 'Générer la preview' : 'Suivant'} {step === 3 ? null : <ArrowRight className="h-4 w-4" aria-hidden />}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={!preview}
            data-testid="mm-open-confirm"
            className="ml-auto flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden /> Envoyer maintenant
          </button>
        )}
      </div>

      <SendConfirmationDialog open={confirmOpen} count={preview?.total ?? 0} onConfirm={confirmSend} onCancel={() => setConfirmOpen(false)} busy={sending} />
    </div>
  )
}
