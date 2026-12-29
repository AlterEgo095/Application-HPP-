import { OfflineBanner } from '@/components/hpp/offline-banner'
import { GestionNav } from '@/components/hpp/gestion-nav'

export const metadata = {
  title: "HPP Gestion",
  robots: { index: false, follow: false },
  alternates: { canonical: "/gestion" },
}


/** Shell gestion STAFF — bottom nav + garde (middleware) + bandeau hors-ligne. */
export default function GestionLayout({ children }: { children: React.ReactNode }) {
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
