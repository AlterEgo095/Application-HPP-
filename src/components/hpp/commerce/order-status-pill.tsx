'use client'

/**
 * OrderStatusPill (Phase 3) — badge compact statut commande.
 * Palette : PENDING amber, CONFIRMED blue, IN_PROGRESS violet,
 * DELIVERED green, CANCELLED gray.
 */
import { Badge } from '@/components/ui/badge'

export type OrderStatus = 'PENDING' | 'CONFIRMED' | 'IN_PROGRESS' | 'DELIVERED' | 'CANCELLED'

const ORDER_STATUS_STYLES: Record<OrderStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  CONFIRMED: 'bg-blue-50 text-[#003087] border-blue-200',
  IN_PROGRESS: 'bg-violet-100 text-violet-800 border-violet-200',
  DELIVERED: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-200',
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'En attente',
  CONFIRMED: 'Confirmée',
  IN_PROGRESS: 'En cours',
  DELIVERED: 'Livrée',
  CANCELLED: 'Annulée',
}

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status as OrderStatus] ?? status
}

export function OrderStatusPill({ status, className = '' }: { status: string; className?: string }) {
  const style = ORDER_STATUS_STYLES[status as OrderStatus] ?? 'bg-slate-100 text-slate-700 border-slate-200'
  return (
    <Badge variant="outline" className={`${style} font-medium ${className}`}>
      {orderStatusLabel(status)}
    </Badge>
  )
}
