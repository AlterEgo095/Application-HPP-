'use client'

/** Menu contextuel long-press (Phase 2 §3.1) — chargé en lazy depuis la liste clients. */
import Link from 'next/link'
import { Phone, Mail, Copy, Eye } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export interface ContextMenuClient {
  id: string
  name: string
  email?: string | null
  phone?: string | null
}

export default function ClientContextMenu({
  client,
  onClose,
  onCopy,
}: {
  client: ContextMenuClient
  onClose: () => void
  onCopy: (text: string) => void
}) {
  return (
    <BottomSheet open={true} onOpenChange={(v) => { if (!v) onClose() }} title={client.name}>
      <ul className="space-y-1.5 pb-2">
        {client.email && (
          <li><button type="button" onClick={() => { onCopy(client.email!); onClose() }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Copy className="h-4 w-4" /> Copier email</button></li>
        )}
        {client.phone && (
          <li><button type="button" onClick={() => { onCopy(client.phone!); onClose() }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Copy className="h-4 w-4" /> Copier téléphone</button></li>
        )}
        {client.phone && (
          <li><a href={`tel:${client.phone}`} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Phone className="h-4 w-4" /> Appeler</a></li>
        )}
        {client.email && (
          <li><a href={`mailto:${client.email}`} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Mail className="h-4 w-4" /> Email</a></li>
        )}
        <li>
          <Link href={`/gestion/clients/${client.id}`} onClick={onClose} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold">
            <Eye className="h-4 w-4" /> Voir fiche
          </Link>
        </li>
      </ul>
    </BottomSheet>
  )
}
