'use client'

/** RoleBadge (Phase 2 §5) — badge rôle staff. */
export function RoleBadge({ role }: { role: string }) {
  const styles: Record<string, string> = {
    ADMIN: 'bg-violet-100 text-violet-800',
    COMMERCIAL: 'bg-blue-50 text-[#0B5FFF]',
    OPERATIONS: 'bg-teal-50 text-teal-700',
    CLIENT: 'bg-slate-100 text-slate-700',
  }
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${styles[role] ?? 'bg-slate-100 text-slate-700'}`}>
      {role}
    </span>
  )
}
