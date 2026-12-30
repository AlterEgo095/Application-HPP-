import { redirect } from 'next/navigation'
import { OfflineBanner } from '@/components/hpp/offline-banner'
import { GestionNav } from '@/components/hpp/gestion-nav'
import { getSession } from '@/lib/hpp-auth'
import { STAFF_ROLES, type StaffRole } from '@/lib/hpp-rbac'

export const metadata = {
  title: "HPP Gestion",
  robots: { index: false, follow: false },
  alternates: { canonical: "/gestion" },
}

/**
 * Shell gestion STAFF — bottom nav + bandeau hors-ligne.
 *
 * Garde en profondeur (8J-sécurité) : le middleware (edge) valide le JWT + le rôle/scope ;
 * CE layout Server Component revalide la session côté serveur avec la DB (tokenVersion,
 * isActive, rôle courant) → une session révoquée/périmée obtient un 307 vers /login,
 * jamais le shell ni une page de gestion.
 */
export default async function GestionLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession('GESTION')
  if (!session || !STAFF_ROLES.includes(session.role as StaffRole)) {
    redirect('/login?tab=staff')
  }
  return (
    <div className="min-h-screen bg-slate-100 lg:bg-gray-50">
      <div className="lg:pl-64">
        <OfflineBanner />
      </div>
      <GestionNav />
      <div className="lg:pl-64">
        <main className="mx-auto w-full max-w-lg px-4 pb-24 pt-4 lg:max-w-6xl lg:px-8 lg:pb-12 lg:pt-8">
          {children}
        </main>
      </div>
    </div>
  )
}
