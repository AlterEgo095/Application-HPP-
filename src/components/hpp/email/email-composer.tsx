'use client'

/**
 * Phase 8G-1 (restauration FS) — EmailComposer (D-P8G-1=A).
 *
 * BottomSheet en 2 ÉTAPES OBLIGATOIRES (jamais d'envoi automatique) :
 * 1. formulaire (to/cc/subject/body + modèle optionnel + pièces jointes)
 *    → « Vérifier et envoyer » ;
 * 2. aperçu sanitizé (DOMPurify client) + récap destinataires
 *    → « Confirmer l'envoi » → POST /api/gestion/emails/send.
 *
 * INC-8G-3 : les chips de pièces jointes démarrent TOUTES désélectionnées
 * (sélection initiale = tableau VIDE) — le toggle ajoute/retire explicitement.
 * Aucune PII en localStorage — rien n'est persisté (INC-8G, §7 8G).
 * Statut PENDING = file SMTP dormante (comportement attendu, D-P8G-6).
 */
import { useMemo, useState } from 'react'
import DOMPurify from 'isomorphic-dompurify'
import { AlertCircle, Loader2, Mail, Paperclip, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { api } from '@/lib/hpp-client'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'

export interface EmailComposerPrefill {
  to?: string
  subject?: string
  attachmentOptions?: { documentId?: string; quoteId?: string; invoiceId?: string; label: string }[]
}

type TemplateKey = 'QUOTE_SENT' | 'INVOICE_ISSUED' | 'SHIPMENT_IN_TRANSIT' | 'SHIPMENT_DELIVERED' | 'CUSTOM'

/** Modèles côté client (texte FR simple — le rendu serveur est échappé). */
const TEMPLATES: Record<Exclude<TemplateKey, 'CUSTOM'>, { label: string; subject: string; body: string }> = {
  QUOTE_SENT: {
    label: 'Devis envoyé',
    subject: 'HPP — Votre devis est disponible',
    body: "<p>Bonjour,</p><p>Votre devis est disponible dans votre portail HPP. Vous pouvez l'accepter ou le refuser depuis votre espace.</p><p>Cordialement,<br/>L'équipe HPP</p>",
  },
  INVOICE_ISSUED: {
    label: 'Facture émise',
    subject: 'HPP — Votre facture est disponible',
    body: "<p>Bonjour,</p><p>Votre facture est disponible dans votre portail HPP. Elle est téléchargeable au format PDF.</p><p>Cordialement,<br/>L'équipe HPP</p>",
  },
  SHIPMENT_IN_TRANSIT: {
    label: 'Colis en transit',
    subject: 'HPP — Votre colis est en transit',
    body: '<p>Bonjour,</p><p>Votre colis est en route vers sa destination. Le suivi est disponible dans votre portail HPP.</p><p>Cordialement,<br/>L\'équipe HPP</p>',
  },
  SHIPMENT_DELIVERED: {
    label: 'Colis livré',
    subject: 'HPP — Votre colis a été livré',
    body: '<p>Bonjour,</p><p>Votre colis a été livré. Merci de votre confiance.</p><p>Cordialement,<br/>L\'équipe HPP</p>',
  },
}

interface SendResponse {
  ok: boolean
  id: string
  status: 'SENT' | 'FAILED' | 'PENDING'
}

export function EmailComposer({
  open,
  onOpenChange,
  prefill,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  prefill?: EmailComposerPrefill
}) {
  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [to, setTo] = useState(prefill?.to ?? '')
  const [cc, setCc] = useState('')
  const [subject, setSubject] = useState(prefill?.subject ?? '')
  const [body, setBody] = useState('')
  const [templateKey, setTemplateKey] = useState<TemplateKey | ''>('')
  // INC-8G-3 : sélection initiale VIDE — aucune chip pré-cochée.
  const [selectedChips, setSelectedChips] = useState<number[]>([])
  const [formError, setFormError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  const attachmentOptions = useMemo(() => prefill?.attachmentOptions ?? [], [prefill])

  const sanitizedPreview = useMemo(() => DOMPurify.sanitize(body), [body])

  function applyTemplate(key: TemplateKey) {
    setTemplateKey(key)
    setFormError(null)
    if (key === 'CUSTOM') return // CUSTOM = texte libre, champs inchangés
    const t = TEMPLATES[key]
    setSubject(t.subject)
    setBody(t.body)
  }

  function toggleChip(index: number) {
    setSelectedChips((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]))
  }

  function resetForm() {
    setStep('form')
    setTo(prefill?.to ?? '')
    setCc('')
    setSubject(prefill?.subject ?? '')
    setBody('')
    setTemplateKey('')
    setSelectedChips([]) // INC-8G-3 : retour à vide, jamais de sélection héritée
    setFormError(null)
  }

  function goToConfirm() {
    if (!to.trim()) return setFormError('Destinataire obligatoire')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) return setFormError('Adresse email du destinataire invalide')
    if (cc.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cc.trim())) return setFormError('Adresse email en copie invalide')
    if (!subject.trim()) return setFormError('Objet obligatoire')
    if (!body.trim()) return setFormError('Corps du message obligatoire')
    setFormError(null)
    setStep('confirm')
  }

  async function confirmSend() {
    setSending(true)
    try {
      const attachments = selectedChips
        .map((i) => attachmentOptions[i])
        .filter(Boolean)
        .map((o) => ({
          ...(o.documentId ? { documentId: o.documentId } : {}),
          ...(o.quoteId ? { quoteId: o.quoteId } : {}),
          ...(o.invoiceId ? { invoiceId: o.invoiceId } : {}),
          name: o.label,
        }))
      const res = await api<SendResponse>('/api/gestion/emails/send', {
        method: 'POST',
        body: JSON.stringify({
          to: to.trim(),
          ...(cc.trim() ? { cc: cc.trim() } : {}),
          subject: subject.trim(),
          body,
          ...(templateKey ? { templateKey } : {}),
          ...(attachments.length ? { attachments } : {}),
        }),
      })
      if (res.status === 'PENDING') {
        toast.success('Email enregistré', {
          description: 'File SMTP en attente — envoi dès configuration du serveur d’envoi.',
        })
      } else {
        toast.success('Email enregistré')
      }
      onOpenChange(false)
      resetForm()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setSending(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={step === 'form' ? 'Nouvel email' : 'Vérifier et envoyer'}>
      <div data-testid="email-composer" className="space-y-4">
        {step === 'form' ? (
          <>
            {/* Modèle optionnel (5 TemplateKey) — préremplit objet + corps */}
            <div className="space-y-1.5">
              <Label htmlFor="composer-template">Modèle (optionnel)</Label>
              <Select value={templateKey} onValueChange={(v) => applyTemplate(v as TemplateKey)}>
                <SelectTrigger id="composer-template" aria-label="Choisir un modèle d'email" className="h-11 w-full">
                  <SelectValue placeholder="Texte personnalisé" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="QUOTE_SENT">Devis envoyé</SelectItem>
                  <SelectItem value="INVOICE_ISSUED">Facture émise</SelectItem>
                  <SelectItem value="SHIPMENT_IN_TRANSIT">Colis en transit</SelectItem>
                  <SelectItem value="SHIPMENT_DELIVERED">Colis livré</SelectItem>
                  <SelectItem value="CUSTOM">Personnalisé</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="composer-to">Destinataire</Label>
              <Input
                id="composer-to"
                data-testid="composer-to"
                type="email"
                inputMode="email"
                autoComplete="off"
                placeholder="client@exemple.com"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="h-11"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="composer-cc">Copie (optionnel)</Label>
              <Input
                id="composer-cc"
                data-testid="composer-cc"
                type="email"
                inputMode="email"
                autoComplete="off"
                placeholder="collegue@hpph.net"
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                className="h-11"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="composer-subject">Objet</Label>
              <Input
                id="composer-subject"
                data-testid="composer-subject"
                type="text"
                maxLength={200}
                placeholder="Objet de l'email"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="h-11"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="composer-body">Message</Label>
              <Textarea
                id="composer-body"
                data-testid="composer-body"
                aria-label="Corps du message"
                rows={8}
                maxLength={20000}
                placeholder="Contenu de l'email (HTML simple autorisé : <p>, <strong>…)"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>

            {/* Chips pièces jointes — PDFs figés uniquement, max 5 (INC-8G-3) */}
            {attachmentOptions.length > 0 && (
              <div className="space-y-1.5">
                <Label>Pièces jointes (max 5)</Label>
                <div className="flex flex-wrap gap-2">
                  {attachmentOptions.map((o, i) => {
                    const selected = selectedChips.includes(i)
                    return (
                      <button
                        key={`${o.label}-${i}`}
                        type="button"
                        data-testid={`composer-chip-${i}`}
                        aria-pressed={selected}
                        onClick={() => toggleChip(i)}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                          selected
                            ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#0B5FFF]'
                            : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400'
                        }`}
                      >
                        <Paperclip className="h-3.5 w-3.5" aria-hidden />
                        {o.label}
                        <span className="sr-only">{selected ? '— retirer' : '— ajouter'}</span>
                      </button>
                    )
                  })}
                </div>
                <p className="text-[11px] text-slate-500">PDFs figés uniquement — cliquez pour ajouter ou retirer.</p>
              </div>
            )}

            {formError && (
              <p role="alert" className="flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {formError}
              </p>
            )}

            <Button
              type="button"
              data-testid="composer-confirm"
              onClick={goToConfirm}
              className="h-11 w-full rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0a54e6]"
            >
              <Mail className="h-4 w-4" aria-hidden /> Vérifier et envoyer
            </Button>
          </>
        ) : (
          <>
            {/* Étape 2 : aperçu sanitizé + récap destinataires (aucun envoi auto) */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Destinataire</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{to}</p>
              {cc.trim() && (
                <>
                  <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Copie</p>
                  <p className="mt-1 text-sm text-slate-800">{cc}</p>
                </>
              )}
              <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Objet</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{subject}</p>
              {selectedChips.length > 0 && (
                <>
                  <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Pièces jointes ({selectedChips.length})
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {selectedChips.map((i) => (
                      <li key={i} className="flex items-center gap-1.5 text-sm text-slate-700">
                        <Paperclip className="h-3.5 w-3.5 text-slate-400" aria-hidden /> {attachmentOptions[i]?.label}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Aperçu du message (sanitizé)</Label>
              <div
                data-testid="composer-preview"
                aria-label="Aperçu sécurisé du message"
                className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 [&_a]:text-[#0B5FFF] [&_p]:my-1.5 [&_strong]:font-semibold"
                dangerouslySetInnerHTML={{ __html: sanitizedPreview }}
              />
            </div>

            <p className="flex items-start gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-600" aria-hidden />
              Le contenu est nettoyé avant enregistrement. Sans serveur SMTP configuré, l&apos;email reste en file d&apos;attente.
            </p>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep('form')}
                disabled={sending}
                className="h-11 min-w-[44px] flex-1 rounded-xl"
              >
                Retour
              </Button>
              <Button
                type="button"
                data-testid="composer-send"
                onClick={confirmSend}
                disabled={sending}
                className="h-11 min-w-[44px] flex-1 rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0a54e6]"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Mail className="h-4 w-4" aria-hidden />}
                Confirmer l&apos;envoi
              </Button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
