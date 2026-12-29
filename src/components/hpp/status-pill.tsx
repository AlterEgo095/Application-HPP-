'use client'

/**
 * StatusPill + mapping couleur (5 statuts expédition + statuts métier, §7.3).
 */
import { Badge } from '@/components/ui/badge'

const STATUS_STYLES: Record<string, string> = {
  // Expéditions (jamais « temps réel » dans l'UI)
  COLLECTED: 'bg-amber-100 text-amber-800 border-amber-200',
  IN_TRANSIT: 'bg-[#00D4AA]/15 text-teal-800 border-[#00D4AA]/30',
  CUSTOMS: 'bg-[#FFB020]/15 text-amber-900 border-[#FFB020]/30',
  DELIVERED: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  CANCELLED: 'bg-red-100 text-red-800 border-red-200',
  // Pipeline demandes
  NEW: 'bg-blue-50 text-[#003087] border-blue-200',
  TRIAGED: 'bg-violet-100 text-violet-800 border-violet-200',
  CONVERTED: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  ARCHIVED: 'bg-slate-100 text-slate-600 border-slate-200',
  // Devis / factures / clients
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  SENT: 'bg-blue-50 text-[#003087] border-blue-200',
  ACCEPTED: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  REFUSED: 'bg-red-100 text-red-800 border-red-200',
  EXPIRED: 'bg-slate-100 text-slate-600 border-slate-200',
  ISSUED: 'bg-blue-50 text-[#003087] border-blue-200',
  VOID: 'bg-red-100 text-red-800 border-red-200',
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  ACTIVE: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  REJECTED: 'bg-red-100 text-red-800 border-red-200',
  OPEN: 'bg-amber-100 text-amber-800 border-amber-200',
  IN_REVIEW: 'bg-blue-50 text-[#003087] border-blue-200',
  RESOLVED: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  CLOSED: 'bg-slate-100 text-slate-600 border-slate-200',
}

const STATUS_LABELS: Record<string, string> = {
  COLLECTED: 'Collecté',
  IN_TRANSIT: 'En transit',
  CUSTOMS: 'En douane',
  DELIVERED: 'Livré',
  CANCELLED: 'Annulé',
  NEW: 'Nouveau',
  TRIAGED: 'Qualifié',
  CONVERTED: 'Converti',
  ARCHIVED: 'Archivé',
  DRAFT: 'Brouillon',
  SENT: 'Envoyé',
  ACCEPTED: 'Accepté',
  REFUSED: 'Refusé',
  EXPIRED: 'Expiré',
  ISSUED: 'Émise',
  VOID: 'Annulée',
  PENDING: 'En attente',
  ACTIVE: 'Actif',
  REJECTED: 'Refusé',
  OPEN: 'Ouverte',
  IN_REVIEW: 'En analyse',
  RESOLVED: 'Résolue',
  CLOSED: 'Clôturée',
}

export function StatusPill({ status, className = '' }: { status: string; className?: string }) {
  const style = STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-700 border-slate-200'
  return (
    <Badge variant="outline" className={`${style} font-medium ${className}`}>
      {STATUS_LABELS[status] ?? status}
    </Badge>
  )
}
