import { OfflineBanner } from '@/components/hpp/offline-banner'
import { PortailNav } from '@/components/hpp/portail-nav'
import { NotificationPermissionPrompt } from '@/components/ui/NotificationPermissionPrompt'

export const metadata = {
  title: "Portail client HPP",
  robots: { index: false, follow: false },
  alternates: { canonical: "/portail" },
}


/** Shell portail CLIENT — bottom nav + garde (middleware) + bandeau hors-ligne + push D18 + queue offline D19. */
export default function PortailLayout({ children }: { children: React.ReactNode }) {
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
