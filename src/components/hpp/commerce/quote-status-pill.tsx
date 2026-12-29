'use client'

/**
 * QuoteStatusPill (Phase 3) — badge compact statut devis.
 * Palette projet : DRAFT slate, SENT blue, ACCEPTED green, REFUSED red,
 * EXPIRED amber, CANCELLED gray (identique à status-pill.tsx).
 */
import { Badge } from '@/components/ui/badge'

export type QuoteStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REFUSED' | 'EXPIRED' | 'CANCELLED'

const QUOTE_STATUS_STYLES: Record<QuoteStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  SENT: 'bg-blue-50 text-[#003087] border-blue-200',
  ACCEPTED: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  REFUSED: 'bg-red-100 text-red-800 border-red-200',
  EXPIRED: 'bg-amber-100 text-amber-800 border-amber-200',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-200',
}

const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  DRAFT: 'Brouillon',
  SENT: 'Envoyé',
  ACCEPTED: 'Accepté',
  REFUSED: 'Refusé',
  EXPIRED: 'Expiré',
  CANCELLED: 'Annulé',
}

export function quoteStatusLabel(status: string): string {
  return QUOTE_STATUS_LABELS[status as QuoteStatus] ?? status
}

export function QuoteStatusPill({ status, className = '' }: { status: string; className?: string }) {
  const style = QUOTE_STATUS_STYLES[status as QuoteStatus] ?? 'bg-slate-100 text-slate-700 border-slate-200'
  return (
    <Badge variant="outline" className={`${style} font-medium ${className}`}>
      {quoteStatusLabel(status)}
    </Badge>
  )
}
