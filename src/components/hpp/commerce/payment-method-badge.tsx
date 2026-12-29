'use client'

/**
 * PaymentMethodBadge (Phase 3) — icône lucide + libellé FR pour les 6
 * méthodes de paiement (M_PESA / ORANGE / AIRTEL / VIREMENT / CASH / AUTRE).
 */
import type { LucideIcon } from 'lucide-react'
import { Smartphone, Landmark, Banknote, MoreHorizontal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'

export const PAYMENT_METHODS = ['M_PESA', 'ORANGE', 'AIRTEL', 'VIREMENT', 'CASH', 'AUTRE'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export interface PaymentMethodOption {
  method: PaymentMethod
  label: string
  icon: LucideIcon
}

export const PAYMENT_METHOD_OPTIONS: PaymentMethodOption[] = [
  { method: 'M_PESA', label: 'M-Pesa', icon: Smartphone },
  { method: 'ORANGE', label: 'Orange Money', icon: Smartphone },
  { method: 'AIRTEL', label: 'Airtel Money', icon: Smartphone },
  { method: 'VIREMENT', label: 'Virement', icon: Landmark },
  { method: 'CASH', label: 'Espèces', icon: Banknote },
  { method: 'AUTRE', label: 'Autre', icon: MoreHorizontal },
]

export function paymentMethodOption(method: string): PaymentMethodOption | undefined {
  return PAYMENT_METHOD_OPTIONS.find((o) => o.method === method)
}

export function paymentMethodLabel(method: string): string {
  return paymentMethodOption(method)?.label ?? method
}

export function PaymentMethodBadge({ method, className = '' }: { method: string; className?: string }) {
  const option = paymentMethodOption(method)
  const Icon = option?.icon ?? MoreHorizontal
  return (
    <Badge variant="outline" className={`bg-slate-100 text-slate-700 border-slate-200 font-medium gap-1 ${className}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {option?.label ?? method}
    </Badge>
  )
}
