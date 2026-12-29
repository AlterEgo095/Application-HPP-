'use client'

/**
 * Phase 8E-2 — /gestion/more/text-templates — bibliothèque de blocs de texte.
 * 5 catégories FIXES (D-P8E-3) : CGV · PAYMENT_TERMS · DELIVERY · WARRANTY · LEGAL.
 * Lecture : ADMIN + COMMERCIAL · Création/édition/archivage : ADMIN only.
 * Contenu = HTML sanitizé (double ceinture client+serveur), variables {{...}}
 * résolues SERVEUR au rendu PDF uniquement.
 * « Insérer » → BottomSheet sélection entité (devis/facture/commande DRAFT) →
 * applique dans notesPublic (PATCH + historique versions).
 * Couleurs catégories (continuité design) : CGV=brand, PAYMENT_TERMS=accent,
 * DELIVERY=success, WARRANTY=warning, LEGAL=muted.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Plus, Pencil, Archive, Loader2, Star, SendToBack, FileText, Receipt, ShoppingCart, Eye,
} from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { api } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import RichTextEditorLazy from '@/components/hpp/rich-text-editor-lazy'
import { RichNotesDisplay, TEXT_TEMPLATE_VARIABLES } from '@/components/hpp/rich-notes-card'
import { Button } from '@/components/ui/button'

interface TextTemplateRow {
  id: string
  name: string
  category: string
  content: string
  isDefault: boolean
  createdBy: string
  createdAt: string
  updatedAt: string
}

const CATEGORIES = [
  { key: 'CGV', label: 'CGV', chip: 'bg-[#0B5FFF]/10 text-[#0B5FFF]', hint: 'Conditions générales de vente' },
  { key: 'PAYMENT_TERMS', label: 'Paiement', chip: 'bg-amber-100 text-amber-800', hint: 'Modalités et délais de paiement' },
  { key: 'DELIVERY', label: 'Livraison', chip: 'bg-green-100 text-green-800', hint: 'Délais et modes de livraison' },
  { key: 'WARRANTY', label: 'Garantie', chip: 'bg-orange-100 text-orange-800', hint: 'Garanties et retours' },
  { key: 'LEGAL', label: 'Légal', chip: 'bg-slate-200 text-slate-700', hint: 'Mentions légales et litiges' },
] as const

type CategoryKey = (typeof CATEGORIES)[number]['key']

interface InsertEntity {
  id: string
  number: string | null
  status: string
  clientName: string
}

export default function TextTemplatesPage() {
  const [activeCat, setActiveCat] = useState<CategoryKey>('CGV')
  const [items, setItems] = useState<TextTemplateRow[] | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<TextTemplateRow | null>(null)
  const [form, setForm] = useState({ name: '', category: 'CGV' as CategoryKey, content: '', isDefault: false })
  const [saving, setSaving] = useState(false)
  const [previewOpen, setPreviewOpen] = useState<TextTemplateRow | null>(null)
  // flux d'insertion
  const [insertFor, setInsertFor] = useState<TextTemplateRow | null>(null)
  const [entityKind, setEntityKind] = useState<'QUOTE' | 'INVOICE' | 'ORDER' | null>(null)
  const [entitySearch, setEntitySearch] = useState('')
  const [entities, setEntities] = useState<InsertEntity[] | null>(null)
  const [entitiesLoading, setEntitiesLoading] = useState(false)
  const [inserting, setInserting] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await api<{ items: TextTemplateRow[] }>('/api/gestion/text-templates')
      setItems(d.items)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Chargement impossible')
      setItems([])
    }
  }, [])

  useEffect(() => {
    void load()
    // sonde RBAC silencieuse : POST échoue (403) pour COMMERCIAL → lecture seule
    api<{ template?: { id: string } }>('/api/gestion/text-templates', { method: 'POST', body: JSON.stringify({ name: '__probe__', category: 'LEGAL', content: 'probe' }) })
      .then((d) => {
        setIsAdmin(true)
        if (d.template?.id) void api(`/api/gestion/text-templates/${d.template.id}`, { method: 'DELETE' }).catch(() => {})
      })
      .catch(() => setIsAdmin(false))
  }, [load])

  const catItems = useMemo(
    () => (items ?? []).filter((t) => t.category === activeCat),
    [items, activeCat],
  )

  function openCreate() {
    setEditing(null)
    setForm({ name: '', category: activeCat, content: '', isDefault: false })
    setEditorOpen(true)
  }

  function openEdit(t: TextTemplateRow) {
    setEditing(t)
    setForm({ name: t.name, category: t.category as CategoryKey, content: t.content, isDefault: t.isDefault })
    setEditorOpen(true)
  }

  async function save() {
    if (!form.name.trim()) {
      toast.error('Le nom est requis')
      return
    }
    if (!form.content.trim()) {
      toast.error('Le contenu est requis')
      return
    }
    setSaving(true)
    try {
      if (editing) {
        await api(`/api/gestion/text-templates/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: form.name, content: form.content, isDefault: form.isDefault }),
        })
        toast.success('Template mis à jour')
      } else {
        await api('/api/gestion/text-templates', {
          method: 'POST',
          body: JSON.stringify(form),
        })
        toast.success('Template créé')
      }
      setEditorOpen(false)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Enregistrement impossible')
    } finally {
      setSaving(false)
    }
  }

  async function archive(t: TextTemplateRow) {
    if (!window.confirm(`Archiver « ${t.name} » ? (soft-delete — l'historique est conservé)`)) return
    try {
      await api(`/api/gestion/text-templates/${t.id}`, { method: 'DELETE' })
      toast.success('Template archivé')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Archivage impossible')
    }
  }

  // ---------- Flux d'insertion dans un document ----------
  const loadEntities = useCallback(async (kind: Exclude<typeof entityKind, null>, search: string) => {
    setEntitiesLoading(true)
    try {
      const statuses: Record<string, string> = { QUOTE: 'DRAFT', INVOICE: 'DRAFT', ORDER: 'PENDING' }
      const q = new URLSearchParams({ status: statuses[kind], limit: '15' })
      if (search.trim()) q.set('search', search.trim())
      const d = await api<{ items: { id: string; number: string | null; status: string; client: { name: string } }[] }>(
        `/api/gestion/${kind === 'QUOTE' ? 'quotes' : kind === 'INVOICE' ? 'invoices' : 'orders'}?${q.toString()}`,
      )
      setEntities(d.items.map((i) => ({ id: i.id, number: i.number, status: i.status, clientName: i.client?.name ?? '' })))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Chargement des entités impossible')
      setEntities([])
    } finally {
      setEntitiesLoading(false)
    }
  }, [])

  function openInsert(t: TextTemplateRow) {
    setInsertFor(t)
    setEntityKind('QUOTE')
    setEntitySearch('')
    setEntities(null)
  }

  useEffect(() => {
    if (insertFor && entityKind) {
      const t = setTimeout(() => void loadEntities(entityKind, entitySearch), 250)
      return () => clearTimeout(t)
    }
  }, [insertFor, entityKind, entitySearch, loadEntities])

  async function applyToEntity(entity: InsertEntity) {
    if (!insertFor || !entityKind) return
    setInserting(entity.id)
    try {
      const detail = await api<{ quote?: { notesPublic: string | null }; invoice?: { notesPublic: string | null }; order?: { notesPublic: string | null } }>(
        `/api/gestion/${entityKind === 'QUOTE' ? 'quotes' : entityKind === 'INVOICE' ? 'invoices' : 'orders'}/${entity.id}`,
      )
      const current = detail.quote?.notesPublic ?? detail.invoice?.notesPublic ?? detail.order?.notesPublic ?? ''
      const stamp = `<div>${insertFor.content}</div>`
      const merged = current ? `${current}${stamp}` : stamp
      await api(
        `/api/gestion/${entityKind === 'QUOTE' ? 'quotes' : entityKind === 'INVOICE' ? 'invoices' : 'orders'}/${entity.id}`,
        { method: 'PATCH', body: JSON.stringify({ notesPublic: merged }) },
      )
      toast.success(`Bloc « ${insertFor.name} » inséré dans ${entity.number ?? 'brouillon'}`)
      setInsertFor(null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Insertion impossible')
    } finally {
      setInserting(null)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title="Templates texte" backHref="/gestion/more" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4">
        {/* Onglets catégories (5 fixes) */}
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Catégories de templates" data-hpp-text-template-tabs>
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={activeCat === c.key}
              onClick={() => setActiveCat(c.key)}
              className={`min-h-11 rounded-full px-4 text-xs font-bold transition-colors ${
                activeCat === c.key ? `${c.chip} ring-1 ring-current` : 'bg-white text-slate-500 ring-1 ring-slate-200'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">{CATEGORIES.find((c) => c.key === activeCat)?.hint}</p>

        {/* Liste des templates de la catégorie */}
        {items === null ? (
          <SkeletonList rows={3} />
        ) : catItems.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Aucun template dans cette catégorie"
            description={isAdmin ? 'Créez le premier bloc réutilisable.' : 'Contactez un administrateur pour créer des blocs.'}
          />
        ) : (
          <ul className="space-y-2" data-hpp-text-template-list>
            {catItems.map((t) => (
              <li key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4" data-hpp-text-template={t.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                      {t.name}
                      {t.isDefault && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label="Template par défaut" />}
                    </p>
                    <div className="mt-1.5 max-h-16 overflow-hidden text-xs text-slate-500 [&_a]:text-[#0B5FFF] [&_li]:ml-4 [&_li]:list-disc">
                      <RichNotesDisplay value={t.content} />
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewOpen(t)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    aria-label={`Aperçu de ${t.name}`}
                  >
                    <Eye className="h-3.5 w-3.5" /> Aperçu
                  </button>
                  <button
                    type="button"
                    onClick={() => openInsert(t)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[#0B5FFF] px-3 text-xs font-semibold text-[#0B5FFF] hover:bg-[#0B5FFF]/5"
                    aria-label={`Insérer ${t.name} dans un document`}
                    data-hpp-template-insert={t.id}
                  >
                    <SendToBack className="h-3.5 w-3.5" /> Insérer
                  </button>
                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(t)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                        aria-label={`Modifier ${t.name}`}
                        data-hpp-template-edit={t.id}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Éditer
                      </button>
                      <button
                        type="button"
                        onClick={() => void archive(t)}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-600 hover:bg-red-50"
                        aria-label={`Archiver ${t.name}`}
                      >
                        <Archive className="h-3.5 w-3.5" /> Archiver
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Création — ADMIN only — bottom-20 : AU-DESSUS de la bottom-nav (z-40, h≈64px)
            sinon le CTA est recouvert par la barre de navigation (bug découverte T1 e2e) */}
        {isAdmin && (
          <Button
            className="fixed inset-x-4 bottom-20 z-40 mx-auto max-w-lg bg-[#0B5FFF] text-white shadow-lg"
            onClick={openCreate}
            data-hpp-template-create
          >
            <Plus className="mr-1 h-4 w-4" /> Nouveau template {CATEGORIES.find((c) => c.key === activeCat)?.label}
          </Button>
        )}
      </main>

      {/* Éditeur de template */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" role="dialog" aria-label={editing ? 'Modifier le template' : 'Nouveau template'}>
          <div className="mx-auto max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-8">
            <h3 className="text-base font-semibold text-slate-900">{editing ? 'Modifier le template' : 'Nouveau template'}</h3>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="tpl-name" className="text-xs font-semibold uppercase text-slate-400">Nom</label>
                <input
                  id="tpl-name"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value.slice(0, 120) }))}
                  placeholder="Ex. CGV standard 2026"
                  className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-[#0B5FFF] focus:outline-none"
                  data-hpp-template-name-input
                />
              </div>
              {!editing && (
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-400">Catégorie</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {CATEGORIES.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, category: c.key }))}
                        aria-pressed={form.category === c.key}
                        className={`min-h-11 rounded-full px-3 text-xs font-bold ${form.category === c.key ? `${c.chip} ring-1 ring-current` : 'bg-slate-100 text-slate-500'}`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  id="tpl-default"
                  type="checkbox"
                  checked={form.isDefault}
                  onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <label htmlFor="tpl-default" className="text-sm text-slate-700">Définir comme défaut de la catégorie</label>
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold uppercase text-slate-400">Contenu (texte enrichi)</p>
                <RichTextEditorLazy
                  value={form.content}
                  onChange={(html) => setForm((f) => ({ ...f, content: html }))}
                  placeholder="Rédigez le bloc… les variables {{client.name}} sont résolues au rendu PDF"
                  variables={[...TEXT_TEMPLATE_VARIABLES]}
                  testId="text-template-editor"
                />
              </div>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setEditorOpen(false)}>Annuler</Button>
                <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={saving} onClick={() => void save()} data-hpp-template-save>
                  {saving ? 'Enregistrement…' : 'Enregistrer'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Aperçu plein */}
      {previewOpen && (
        <BottomSheet open onOpenChange={() => setPreviewOpen(null)} title={`Aperçu — ${previewOpen.name}`}>
          <div className="max-h-96 overflow-y-auto rounded-xl border border-slate-200 p-3 [&_a]:text-[#0B5FFF] [&_li]:ml-4 [&_li]:list-disc" data-hpp-template-preview>
            <RichNotesDisplay value={previewOpen.content} />
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            Les variables {'{{…}}'} restent visibles ici — elles sont résolues côté serveur au rendu PDF (devis, factures, commandes).
          </p>
        </BottomSheet>
      )}

      {/* Insertion dans un document */}
      {insertFor && (
        <BottomSheet open onOpenChange={() => setInsertFor(null)} title={`Insérer « ${insertFor.name} »`}>
          <div className="space-y-3">
            <div className="flex gap-1.5">
              {([
                { key: 'QUOTE', label: 'Devis', icon: FileText },
                { key: 'INVOICE', label: 'Facture', icon: Receipt },
                { key: 'ORDER', label: 'Commande', icon: ShoppingCart },
              ] as const).map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { setEntityKind(key); setEntities(null); setEntitySearch('') }}
                  aria-pressed={entityKind === key}
                  className={`flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border px-2 text-xs font-bold ${
                    entityKind === key ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#0B5FFF]' : 'border-slate-200 text-slate-500'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>
            <input
              value={entitySearch}
              onChange={(e) => setEntitySearch(e.target.value)}
              placeholder="Rechercher par numéro ou client…"
              aria-label="Rechercher un document"
              className="w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-[#0B5FFF] focus:outline-none"
              data-hpp-insert-search
            />
            <div className="max-h-64 overflow-y-auto">
              {entitiesLoading ? (
                <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
              ) : (entities ?? []).length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  Aucun brouillon{entityKind === 'ORDER' ? ' en attente' : ''} — le bloc s&apos;insère uniquement dans les documents modifiables.
                </p>
              ) : (
                <ul className="space-y-1.5" data-hpp-insert-entity-list>
                  {(entities ?? []).map((e) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        disabled={inserting !== null}
                        onClick={() => void applyToEntity(e)}
                        className="flex min-h-11 w-full items-center justify-between rounded-xl border border-slate-100 p-3 text-sm hover:bg-slate-50 disabled:opacity-50"
                        data-hpp-insert-entity={e.id}
                      >
                        <span className="font-mono text-xs text-[#0B5FFF]">{e.number ?? 'Brouillon'}</span>
                        <span className="max-w-[45%] truncate text-xs text-slate-500">{e.clientName} · {e.status}</span>
                        {inserting === e.id && <Loader2 className="h-4 w-4 animate-spin text-[#0B5FFF]" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              Le bloc est ajouté à la suite des notes publiques existantes — version enregistrée dans l&apos;historique.
            </p>
          </div>
        </BottomSheet>
      )}
    </div>
  )
}
