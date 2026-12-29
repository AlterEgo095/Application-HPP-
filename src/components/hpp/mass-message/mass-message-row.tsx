'use client'

/** Phase 8C — ligne de la liste des envois groupés (référence, catégorie, cible, counts). */
import { CATEGORY_META } from './constants'
import type { MassCategory, MassTargetType } from '@/lib/hpp-mass-message'

export interface MassMessageRowItem {
  id: string
  reference: string
  category: string
  title: string
  targetType: string
  channels: string[]
  recipientCount: number
  sentCount: number
  createdAt: string
  sender?: { name: string } | null
}

const TARGET_SHORT: Record<MassTargetType, string> = {
  ALL_CLIENTS: 'Tous clients',
  ALL_STAFF: 'Tout staff',
  TAG: 'Par tag',
  GROUP: 'Liste',
  CUSTOM_LIST: 'Manuel',
}

export function MassMessageRow({ msg }: { msg: MassMessageRowItem }) {
  const meta = CATEGORY_META[(msg.category as MassCategory) in CATEGORY_META ? (msg.category as MassCategory) : 'INFO']
  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" data-testid="mm-row" data-reference={msg.reference}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-bold text-slate-400">{msg.reference}</span>
        <span className="rounded-full px-2 py-0.5 text-[9px] font-bold" style={{ backgroundColor: `${meta.color}18`, color: meta.color }}>
          {meta.label}
        </span>
      </div>
      <p className="mt-1 truncate text-sm font-bold text-slate-900">{msg.title}</p>
      <p className="mt-0.5 text-[10px] text-slate-500">
        {TARGET_SHORT[(msg.targetType as MassTargetType) in TARGET_SHORT ? (msg.targetType as MassTargetType) : 'ALL_CLIENTS']}
        {' · '}{msg.sentCount}/{msg.recipientCount} notifié(s)
        {msg.sender?.name ? ` · par ${msg.sender.name}` : ''}
        {' · '}{new Date(msg.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
      </p>
    </li>
  )
}
