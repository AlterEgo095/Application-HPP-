'use client'

/**
 * StaffCard — card staff liste (Phase 7.5 GAP-ADMIN-1).
 * Avatar initiales colorées par rôle + nom + email + RoleBadge + statut + lastLogin.
 */
import { RoleBadge } from '@/components/hpp/role-badge'

export type StaffRow = {
  id: string
  name: string
  email: string
  role: string
  phone?: string | null
  isActive: boolean
  createdAt?: string | Date
  lastLoginAt?: string | Date | null
  deactivationReason?: string | null
}

const AVATAR_COLORS: Record<string, string> = {
  ADMIN: 'bg-violet-600',
  COMMERCIAL: 'bg-[#0B5FFF]',
  OPERATIONS: 'bg-teal-600',
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

/** Affichage relatif déterministe (sans Intl) — client-safe. */
export function timeAgo(d?: string | Date | null): string {
  if (!d) return 'jamais'
  const dt = typeof d === 'string' ? new Date(d) : d
  const diff = Date.now() - dt.getTime()
  if (diff < 0) return 'jamais'
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return "à l'instant"
  if (mins < 60) return `il y a ${mins} min`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `il y a ${hours} h`
  const days = Math.floor(hours / 24)
  if (days < 31) return `il y a ${days} j`
  const months = Math.floor(days / 30)
  return `il y a ${months} mois`
}

export function StaffCard({
  staff,
  onOpen,
  testId,
}: {
  staff: StaffRow
  onOpen?: () => void
  testId?: string
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid={testId ?? 'staff-card'}
      data-staff-role={staff.role}
      data-staff-active={String(staff.isActive)}
      className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 transition-transform active:scale-[0.99] hover:ring-slate-300"
    >
      <span
        aria-hidden
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${AVATAR_COLORS[staff.role] ?? 'bg-slate-500'}`}
      >
        {initials(staff.name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-slate-900">{staff.name}</span>
          <RoleBadge role={staff.role} />
          {staff.isActive ? (
            <span className="inline-block rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">
              Actif
            </span>
          ) : (
            <span className="inline-block rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
              Inactif
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-xs text-slate-500">{staff.email}</span>
        <span className="mt-0.5 block text-[11px] text-slate-400">
          {staff.isActive ? `Connexion : ${timeAgo(staff.lastLoginAt)}` : `Désactivé — ${staff.deactivationReason ?? 'sans motif'}`}
        </span>
      </span>
    </button>
  )
}
