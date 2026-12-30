import { redirect } from 'next/navigation'
import { OfflineBanner } from '@/components/hpp/offline-banner'
import { PortailNav } from '@/components/hpp/portail-nav'
import { NotificationPermissionPrompt } from '@/components/ui/NotificationPermissionPrompt'
import { getSession } from '@/lib/hpp-auth'

export const metadata = {
  title: "Portail client HPP",
  robots: { index: false, follow: false },
  alternates: { canonical: "/portail" },
}

/**
 * Shell portail CLIENT — bottom nav + bandeau hors-ligne + push D18 + queue offline D19.
 *
 * Garde en profondeur (8J-sécurité) : le middleware (edge) valide le JWT + le rôle/scope ;
 * CE layout Server Component revalide la session côté serveur avec la DB (tokenVersion,
 * isActive, rôle CLIENT) → une session révoquée/périmée obtient un 307 vers /login,
 * jamais le shell ni une page du portail.
 */
export default async function PortailLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession('PORTAIL')
  if (!session || session.role !== 'CLIENT') {
    redirect('/login?tab=client')
  }
  return (
    <div className="min-h-screen bg-slate-50 lg:bg-gray-50">
      <div className="lg:pl-64">
        <OfflineBanner />
      </div>
      <PortailNav />
      <div className="lg:pl-64">
        <main className="mx-auto w-full max-w-lg px-4 pb-24 pt-4 lg:max-w-6xl lg:px-8 lg:pb-12 lg:pt-8">
          {children}
        </main>
      </div>
      <NotificationPermissionPrompt />
    </div>
  )
}
