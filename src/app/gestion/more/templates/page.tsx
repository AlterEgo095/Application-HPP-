'use client'

/**
 * Phase 8A — Modèles de documents : signature scellée (sha256), logos, en-têtes
 * sanitizés (DOMPurify) et templates versionnés (1 ACTIF par docType).
 * Fallback strict : sans template ACTIVE, les PDFs restent au rendu historique.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Eye, ImagePlus, LayoutTemplate, Loader2, PanelTop, PenLine, Upload } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { api } from '@/lib/hpp-client'
import { cachedFetch } from '@/lib/hpp-offline'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { toast } from 'sonner'

/** Options docType (labels FR). */
const DOC_TYPES = [
  { value: 'QUOTE', label: 'Devis' },
  { value: 'INVOICE', label: 'Facture' },
  { value: 'ANNEX', label: 'Annexe' },
] as const

const SIG_ROLES = [
  { value: 'DIRECTRICE', label: 'Directrice' },
  { value: 'COMMERCIAL', label: 'Commercial' },
  { value: 'OPERATIONS', label: 'Opérations' },
] as const

const VARIABLES = [
  '{{client.name}}', '{{client.email}}', '{{client.address}}', '{{client.nif}}',
  '{{company.name}}', '{{company.nif}}', '{{company.rccm}}', '{{company.address}}',
  '{{company.phone}}', '{{company.email}}',
  '{{quote.reference}}', '{{quote.totalFormatted}}', '{{invoice.reference}}', '{{invoice.totalFormatted}}',
  '{{date.today}}',
]

interface TemplateRow {
  id: string
  name: string
  docType: string
  status: string
  version: number
  layout: string
  headerHtml: string | null
  footerHtml: string | null
  signatureId: string | null
  logoUrl: string | null
  updatedAt: string
}

interface SignatureRow {
  id: string
  name: string
  role: string
  imageHash: string
  sizeBytes: number
  widthPx: number
  heightPx: number
  isActive: boolean
  createdAt: string
}

interface HeaderRow {
  id: string
  name: string
  headerHtml: string
  footerHtml: string | null
  isDefault: boolean
  createdAt: string
}

interface TplForm {
  id: string | null
  name: string
  docType: string
  accentColor: string
  showLogo: boolean
  showNifBanner: boolean
  showLegalFooter: boolean
  showPaymentMethods: boolean
  showCgv: boolean
  signatureId: string
  signatureLabel: string
  signatureHeight: number
  logoUrl: string
  headerHtml: string
  footerHtml: string
}

const EMPTY_FORM: TplForm = {
  id: null,
  name: '',
  docType: 'INVOICE',
  accentColor: '',
  showLogo: true,
  showNifBanner: true,
  showLegalFooter: true,
  showPaymentMethods: true,
  showCgv: true,
  signatureId: '',
  signatureLabel: '',
  signatureHeight: 46,
  logoUrl: '',
  headerHtml: '',
  footerHtml: '',
}

function docTypeLabel(v: string): string {
  return DOC_TYPES.find((d) => d.value === v)?.label ?? v
}

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<TemplateRow[] | null>(null)
  const [active, setActive] = useState<Record<string, { id: string; name: string; version: number }>>({})
  const [signatures, setSignatures] = useState<SignatureRow[]>([])
  const [headers, setHeaders] = useState<HeaderRow[]>([])
  const [logos, setLogos] = useState<{ logoUrl: string; name: string }[]>([])
  const [isAdmin, setIsAdmin] = useState(false)

  const [form, setForm] = useState<TplForm | null>(null)
  const [busy, setBusy] = useState(false)
  const [previewBusy, setPreviewBusy] = useState(false)

  const [sigName, setSigName] = useState('')
  const [sigRole, setSigRole] = useState('DIRECTRICE')
  const [sigFile, setSigFile] = useState<File | null>(null)

  const [headerName, setHeaderName] = useState('')
  const [headerHtmlNew, setHeaderHtmlNew] = useState('')
  const [footerHtmlNew, setFooterHtmlNew] = useState('')

  const [confirmActivate, setConfirmActivate] = useState<TemplateRow | null>(null)
  const [confirmArchiveTpl, setConfirmArchiveTpl] = useState<TemplateRow | null>(null)

  const refresh = useCallback(async () => {
    // 8H-1 (D-P8H-1) : cache IndexedDB 1 h — templates/branding restent consultables
    // hors ligne (stale) ; les écritures (upload/activate) restent en ligne.
    const [t, s, h, l] = await Promise.allSettled([
      cachedFetch<{ items: TemplateRow[]; active: Record<string, { id: string; name: string; version: number }> }>('/api/gestion/templates', undefined, { cacheKey: 'gestion-templates' }),
      cachedFetch<{ items: SignatureRow[] }>('/api/gestion/signatures', undefined, { cacheKey: 'gestion-templates-signatures' }),
      cachedFetch<{ items: HeaderRow[] }>('/api/gestion/headers', undefined, { cacheKey: 'gestion-templates-headers' }),
      cachedFetch<{ items: { logoUrl: string; name: string }[] }>('/api/gestion/logos', undefined, { cacheKey: 'gestion-templates-logos' }),
    ])
    if (t.status === 'fulfilled') { setTemplates(t.value.data.items); setActive(t.value.data.active); setIsAdmin(true) }
    else setIsAdmin(false)
    if (s.status === 'fulfilled') setSignatures(s.value.data.items)
    if (h.status === 'fulfilled') setHeaders(h.value.data.items)
    if (l.status === 'fulfilled') setLogos(l.value.data.items)
  }, [])

  useEffect(() => { refresh().catch(() => {}) }, [refresh])

  async function uploadSignature() {
    if (!sigFile || !sigName.trim()) { toast.error('Nom et fichier PNG requis'); return }
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', sigFile)
      fd.append('name', sigName.trim())
      fd.append('role', sigRole)
      const res = await fetch('/api/gestion/signatures', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Erreur ${res.status}`)
      toast.success('Signature scellée (sha256) et enregistrée')
      setSigFile(null); setSigName('')
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function uploadLogo(file: File | null) {
    if (!file) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch('/api/gestion/logos', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message ?? data.error ?? `Erreur ${res.status}`)
      toast.success('Logo scellé et disponible')
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function createHeader() {
    if (!headerName.trim() || !headerHtmlNew.trim()) { toast.error('Nom et HTML requis'); return }
    setBusy(true)
    try {
      await api('/api/gestion/headers', { method: 'POST', body: JSON.stringify({ name: headerName.trim(), headerHtml: headerHtmlNew, footerHtml: footerHtmlNew }) })
      toast.success('En-tête créé (HTML sanitizé)')
      setHeaderName(''); setHeaderHtmlNew(''); setFooterHtmlNew('')
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  function layoutJson(f: TplForm): string {
    return JSON.stringify({
      showLogo: f.showLogo,
      accentColor: /^#[0-9a-fA-F]{6}$/.test(f.accentColor) ? f.accentColor : null,
      showNifBanner: f.showNifBanner,
      showLegalFooter: f.showLegalFooter,
      showPaymentMethods: f.showPaymentMethods,
      showCgv: f.showCgv,
      signature: f.signatureId ? { label: f.signatureLabel.trim() || null, heightPt: f.signatureHeight } : null,
    })
  }

  async function saveTemplate(asActive: boolean) {
    if (!form) return
    if (!form.name.trim()) { toast.error('Nom du template requis'); return }
    setBusy(true)
    try {
      const body = {
        name: form.name.trim(),
        docType: form.docType,
        layout: layoutJson(form),
        headerHtml: form.headerHtml,
        footerHtml: form.footerHtml,
        signatureId: form.signatureId || null,
        logoUrl: form.logoUrl || null,
        ...(form.id ? {} : { status: asActive ? 'ACTIVE' : 'DRAFT' }),
      }
      if (form.id) {
        await api(`/api/gestion/templates/${form.id}`, { method: 'PATCH', body: JSON.stringify({ ...body, ...(asActive ? { status: 'ACTIVE' } : {}) }) })
        toast.success(asActive ? 'Template activé (v+1) — l\u2019ancien actif est archivé' : 'Template mis à jour')
      } else {
        await api('/api/gestion/templates', { method: 'POST', body: JSON.stringify(body) })
        toast.success(asActive ? 'Template créé et activé' : 'Template créé en brouillon')
      }
      setForm(null)
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function activate(t: TemplateRow) {
    setBusy(true)
    try {
      await api(`/api/gestion/templates/${t.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'ACTIVE' }) })
      toast.success(`« ${t.name} » activé — émissions ${docTypeLabel(t.docType).toLowerCase()}s utilisent ce template`)
      setConfirmActivate(null)
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function duplicate(t: TemplateRow) {
    setBusy(true)
    try {
      await api(`/api/gestion/templates/${t.id}/duplicate`, { method: 'POST' })
      toast.success('Template dupliqué en brouillon')
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function archiveTpl(t: TemplateRow) {
    setBusy(true)
    try {
      await api(`/api/gestion/templates/${t.id}`, { method: 'DELETE' })
      toast.success('Template archivé — fallback historique si plus aucun actif')
      setConfirmArchiveTpl(null)
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function archiveSignature(s: SignatureRow) {
    setBusy(true)
    try {
      await api(`/api/gestion/signatures/${s.id}`, { method: 'DELETE' })
      toast.success('Signature archivée (fichier scellé conservé)')
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function deleteHeader(h: HeaderRow) {
    setBusy(true)
    try {
      await api(`/api/gestion/headers/${h.id}`, { method: 'DELETE' })
      toast.success('En-tête supprimé — les documents déjà générés restent inchangés')
      await refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setBusy(false) }
  }

  async function previewPdf() {
    if (!form) return
    setPreviewBusy(true)
    try {
      const res = await fetch('/api/gestion/templates/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docType: form.docType,
          layout: layoutJson(form),
          headerHtml: form.headerHtml,
          footerHtml: form.footerHtml,
          signatureId: form.signatureId || null,
          logoUrl: form.logoUrl || null,
        }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.message ?? data.error ?? `Erreur ${res.status}`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally { setPreviewBusy(false) }
  }

  function editTemplate(t: TemplateRow) {
    const layout = JSON.parse(t.layout || '{}') as {
      showLogo?: boolean; accentColor?: string | null; showNifBanner?: boolean; showLegalFooter?: boolean
      showPaymentMethods?: boolean; showCgv?: boolean; signature?: { label?: string | null; heightPt?: number } | null
    }
    setForm({
      id: t.id,
      name: t.name,
      docType: t.docType,
      accentColor: layout.accentColor ?? '',
      showLogo: layout.showLogo !== false,
      showNifBanner: layout.showNifBanner !== false,
      showLegalFooter: layout.showLegalFooter !== false,
      showPaymentMethods: layout.showPaymentMethods !== false,
      showCgv: layout.showCgv !== false,
      signatureId: t.signatureId ?? '',
      signatureLabel: layout.signature?.label ?? '',
      signatureHeight: layout.signature?.heightPt ?? 46,
      logoUrl: t.logoUrl ?? '',
      headerHtml: t.headerHtml ?? '',
      footerHtml: t.footerHtml ?? '',
    })
  }

  const activeSignatures = signatures.filter((s) => s.isActive)

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Modèles de documents</h1>
        <Link href="/gestion/more" className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#0B5FFF] hover:bg-blue-50">
          Retour
        </Link>
      </div>
      <p className="text-xs text-slate-500">
        En-tête, signature directrice et pied de page des devis/factures. Sans template actif, les documents
        utilisent le rendu historique. Les PDFs déjà émis restent immuables.
      </p>

      {/* ---------- Signatures ---------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="tpl-signatures-section">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <PenLine className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Signatures scellées
        </h2>
        {isAdmin && (
          <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <Input placeholder="Nom (ex : Signature Directrice)" value={sigName} onChange={(e) => setSigName(e.target.value)} maxLength={80} />
            <select
              value={sigRole}
              onChange={(e) => setSigRole(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              aria-label="Rôle de la signature"
            >
              {SIG_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <input
              type="file"
              accept="image/png"
              onChange={(e) => setSigFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-[#0B5FFF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              aria-label="Fichier PNG signature (fond transparent, ≥800 px, max 1 Mo)"
            />
            <p className="text-[10px] text-slate-500">PNG fond transparent · largeur ≥ 800 px · max 1 Mo — sceau sha256 calculé à l&apos;upload.</p>
            <Button size="sm" onClick={uploadSignature} disabled={busy || !sigFile || !sigName.trim()} data-testid="tpl-signature-upload">
              <Upload className="h-3.5 w-3.5" /> Sceller et enregistrer
            </Button>
          </div>
        )}
        <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto">
          {signatures.length === 0 && <li className="text-xs text-slate-400">Aucune signature enregistrée.</li>}
          {signatures.map((s) => (
            <li key={s.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
              <img src={`/api/gestion/signatures/${s.id}/image`} alt={`Signature ${s.name}`} className="h-12 w-24 shrink-0 object-contain" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900">{s.name} {!s.isActive && <Badge variant="secondary">archivée</Badge>}</p>
                <p className="text-[10px] text-slate-500">{SIG_ROLES.find((r) => r.value === s.role)?.label ?? s.role} · {s.widthPx}×{s.heightPx}px · {(s.sizeBytes / 1024).toFixed(0)} Ko</p>
                <p className="truncate font-mono text-[9px] text-slate-400" title={s.imageHash}>sha256 {s.imageHash.slice(0, 16)}…</p>
              </div>
              {isAdmin && s.isActive && (
                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => archiveSignature(s)} disabled={busy}>Archiver</Button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- Logos ---------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="tpl-logos-section">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <ImagePlus className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Logos (variantes)
        </h2>
        {isAdmin && (
          <div className="mt-3">
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={(e) => uploadLogo(e.target.files?.[0] ?? null)}
              disabled={busy}
              className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-[#0B5FFF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              aria-label="Upload logo PNG/JPG (max 1 Mo)"
            />
            <p className="mt-1 text-[10px] text-slate-500">PNG ou JPG · max 1 Mo — colorée, blanche et monochrome recommandées.</p>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {logos.length === 0 && <p className="text-xs text-slate-400">Aucun logo uploadé (le logo historique /hpp-logo.jpg reste utilisé).</p>}
          {logos.map((l) => (
            <span key={l.logoUrl} className="rounded-lg bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">{l.name}</span>
          ))}
        </div>
      </section>

      {/* ---------- En-têtes réutilisables ---------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="tpl-headers-section">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <PanelTop className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> En-têtes réutilisables
        </h2>
        <p className="mt-1 text-[10px] text-slate-500">
          HTML simple (b, i, u, p, li, h3…) — sanitizé DOMPurify côté serveur. Variables autorisées : {' '}
          <span className="font-mono">{VARIABLES.slice(0, 6).join(' ')}</span>…
        </p>
        {isAdmin && (
          <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <Input placeholder="Nom (ex : En-tête officiel)" value={headerName} onChange={(e) => setHeaderName(e.target.value)} maxLength={80} />
            <Textarea placeholder={'<p><b>HPP IMPORT-EXPORT</b> — 625, Petit Boulevard, Lumumba 131e Rue</p>'} value={headerHtmlNew} onChange={(e) => setHeaderHtmlNew(e.target.value)} rows={3} maxLength={4000} />
            <Textarea placeholder="Pied additionnel (optionnel) — ex : <p>NIF {{company.nif}} · RCCM {{company.rccm}}</p>" value={footerHtmlNew} onChange={(e) => setFooterHtmlNew(e.target.value)} rows={2} maxLength={4000} />
            <Button size="sm" onClick={createHeader} disabled={busy || !headerName.trim() || !headerHtmlNew.trim()} data-testid="tpl-header-create">Créer l&apos;en-tête</Button>
          </div>
        )}
        <ul className="mt-3 max-h-60 space-y-2 overflow-y-auto">
          {headers.length === 0 && <li className="text-xs text-slate-400">Aucun en-tête.</li>}
          {headers.map((h) => (
            <li key={h.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-900">{h.name} {h.isDefault && <Badge>Défaut</Badge>}</p>
                {isAdmin && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => { setForm({ ...EMPTY_FORM, headerHtml: h.headerHtml, footerHtml: h.footerHtml ?? '', name: `Template ${h.name}` }) }} disabled={busy}>Utiliser</Button>
                    <Button size="sm" variant="ghost" className="text-red-600" onClick={() => deleteHeader(h)} disabled={busy}>Suppr.</Button>
                  </div>
                )}
              </div>
              <p className="mt-1 line-clamp-2 text-[10px] text-slate-500">{h.headerHtml.replace(/<[^>]+>/g, ' ').trim()}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- Templates ---------- */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="tpl-templates-section">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900">
            <LayoutTemplate className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Templates
          </h2>
          {isAdmin && form === null && (
            <Button size="sm" onClick={() => setForm({ ...EMPTY_FORM })} data-testid="tpl-create">Nouveau template</Button>
          )}
        </div>
        <p className="mt-1 text-[10px] text-slate-500">Un seul template ACTIF par type — l&apos;activation archive l&apos;ancien (versionnage conservé).</p>

        {templates === null ? (
          <p className="mt-3 text-sm text-slate-500">Chargement…</p>
        ) : templates.length === 0 && form === null ? (
          <p className="mt-3 text-xs text-slate-400">Aucun template — les documents utilisent le rendu historique Phase 3.</p>
        ) : null}

        <ul className="mt-3 space-y-2">
          {templates?.filter((t) => t.id !== form?.id).map((t) => (
            <li key={t.id} className={`rounded-xl border p-3 ${t.status === 'ACTIVE' ? 'border-[#0B5FFF] bg-blue-50/40' : 'border-slate-200'}`} data-testid={`tpl-row-${t.docType}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {t.name} {t.status === 'ACTIVE' && <Badge data-testid="tpl-active-badge">ACTIF v{t.version}</Badge>}
                    {t.status === 'DRAFT' && <Badge variant="secondary">brouillon</Badge>}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {docTypeLabel(t.docType)} · {t.signatureId ? 'signature ✓' : 'sans signature'} · {t.logoUrl ? 'logo custom' : 'logo historique'}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex shrink-0 flex-wrap justify-end gap-1">
                    {t.status !== 'ACTIVE' && (
                      <Button size="sm" variant="outline" onClick={() => setConfirmActivate(t)} disabled={busy} data-testid={`tpl-activate-${t.docType}`}>Activer</Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => editTemplate(t)} disabled={busy}>Éditer</Button>
                    <Button size="sm" variant="ghost" onClick={() => duplicate(t)} disabled={busy}>Dupliquer</Button>
                    <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setConfirmArchiveTpl(t)} disabled={busy}>Archiver</Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>

        {/* Éditeur de template */}
        {form && (
          <div className="mt-4 space-y-3 rounded-xl border border-[#0B5FFF]/40 bg-slate-50 p-3" data-testid="tpl-editor">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{form.id ? 'Édition du template' : 'Nouveau template'}</h3>
              <Button size="sm" variant="ghost" onClick={() => setForm(null)}>Fermer</Button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <Label htmlFor="tpl-name">Nom</Label>
                <Input id="tpl-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />
              </div>
              <div>
                <Label htmlFor="tpl-doctype">Type de document</Label>
                <select id="tpl-doctype" value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value })} disabled={!!form.id}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  {DOC_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              </div>
              <div>
                <Label htmlFor="tpl-accent">Couleur d&apos;accent (hex, vide = historique)</Label>
                <Input id="tpl-accent" placeholder="#0B5FFF" value={form.accentColor} onChange={(e) => setForm({ ...form, accentColor: e.target.value })} maxLength={7} />
              </div>
              <div>
                <Label htmlFor="tpl-logo">Logo</Label>
                <select id="tpl-logo" value={form.logoUrl} onChange={(e) => setForm({ ...form, logoUrl: e.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Logo historique (/hpp-logo.jpg)</option>
                  {logos.map((l) => <option key={l.logoUrl} value={l.logoUrl}>{l.name}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Switch checked={form.showLogo} onCheckedChange={(v) => setForm({ ...form, showLogo: v })} /> Logo
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Switch checked={form.showNifBanner} onCheckedChange={(v) => setForm({ ...form, showNifBanner: v })} /> Bandeau NIF/RCCM
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Switch checked={form.showLegalFooter} onCheckedChange={(v) => setForm({ ...form, showLegalFooter: v })} /> Pied légal
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Switch checked={form.showPaymentMethods} onCheckedChange={(v) => setForm({ ...form, showPaymentMethods: v })} /> Modalités paiement
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <Switch checked={form.showCgv} onCheckedChange={(v) => setForm({ ...form, showCgv: v })} /> Mention CGV
              </label>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <Label htmlFor="tpl-sig">Signature</Label>
                <select id="tpl-sig" value={form.signatureId} onChange={(e) => setForm({ ...form, signatureId: e.target.value })} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Aucune</option>
                  {activeSignatures.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div>
                <Label htmlFor="tpl-sig-label">Libellé sous signature</Label>
                <Input id="tpl-sig-label" placeholder="La Directrice" value={form.signatureLabel} onChange={(e) => setForm({ ...form, signatureLabel: e.target.value })} maxLength={80} disabled={!form.signatureId} />
              </div>
              <div>
                <Label htmlFor="tpl-sig-h">Hauteur (pt) : {form.signatureHeight}</Label>
                <input id="tpl-sig-h" type="range" min={28} max={90} value={form.signatureHeight} onChange={(e) => setForm({ ...form, signatureHeight: Number(e.target.value) })} disabled={!form.signatureId} className="w-full" />
              </div>
            </div>
            <div>
              <Label htmlFor="tpl-headerhtml">Bandeau d&apos;en-tête (HTML, variables {'{{…}}'})</Label>
              <Textarea id="tpl-headerhtml" value={form.headerHtml} onChange={(e) => setForm({ ...form, headerHtml: e.target.value })} rows={3} maxLength={4000}
                placeholder={'<p><b>{{company.name}}</b> — {{company.address}}</p>'} />
            </div>
            <div>
              <Label htmlFor="tpl-footerhtml">Lignes de pied additionnelles (HTML)</Label>
              <Textarea id="tpl-footerhtml" value={form.footerHtml} onChange={(e) => setForm({ ...form, footerHtml: e.target.value })} rows={2} maxLength={4000}
                placeholder={'<p>NIF {{company.nif}} · RCCM {{company.rccm}} · {{company.phone}}</p>'} />
            </div>
            <details className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">Variables disponibles</summary>
              <p className="mt-2 font-mono text-[10px] leading-relaxed text-slate-600">{VARIABLES.join(' · ')}</p>
            </details>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={previewPdf} disabled={previewBusy || busy} data-testid="tpl-preview">
                {previewBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />} Aperçu PDF
              </Button>
              {form.id ? (
                <>
                  <Button size="sm" variant="outline" onClick={() => saveTemplate(false)} disabled={busy}>Enregistrer</Button>
                  <Button size="sm" onClick={() => saveTemplate(true)} disabled={busy} data-testid="tpl-save-activate">Enregistrer + Activer</Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="outline" onClick={() => saveTemplate(false)} disabled={busy} data-testid="tpl-save-draft">Créer brouillon</Button>
                  <Button size="sm" onClick={() => saveTemplate(true)} disabled={busy} data-testid="tpl-save-active">Créer + Activer</Button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Confirmations */}
      <AlertDialog open={!!confirmActivate} onOpenChange={(o) => !o && setConfirmActivate(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Activer « {confirmActivate?.name} » ?</AlertDialogTitle>
          <AlertDialogDescription>
            Ce template devient l&apos;ACTIF pour les {docTypeLabel(confirmActivate?.docType ?? '')?.toLowerCase()}s émises. L&apos;éventuel template actif
            actuel est archivé automatiquement. Les PDFs déjà émis restent immuables.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmActivate && activate(confirmActivate)} data-testid="tpl-confirm-activate">Activer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!confirmArchiveTpl} onOpenChange={(o) => !o && setConfirmArchiveTpl(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Archiver « {confirmArchiveTpl?.name} » ?</AlertDialogTitle>
          <AlertDialogDescription>
            Le template est archivé (jamais supprimé). Si aucun autre template actif n&apos;existe pour ce type, les documents
            retombent sur le rendu historique Phase 3.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => confirmArchiveTpl && archiveTpl(confirmArchiveTpl)}>Archiver</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
