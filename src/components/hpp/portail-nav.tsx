'use client'

/** Navigation bas d'écran du portail client — badge non-lus live (polling 30 s). */
import { useEffect, useState } from 'react'
import { Home, Package, FolderOpen, MessageSquare, User } from 'lucide-react'
import { BottomNav, type NavTab } from '@/components/hpp/bottom-nav'
import { SidebarNav } from '@/components/hpp/sidebar-nav'
import { api } from '@/lib/hpp-client'

export function PortailNav() {
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    // polling 30 s (fallback simple — §3.4) ; badge décrémenté par markThreadRead
    const tick = () => api<{ unread: number }>('/api/portail/notifications').then((d) => setUnread(d.unread)).catch(() => {})
    tick()
    const t = setInterval(tick, 30_000)
    return () => clearInterval(t)
  }, [])

  const tabs: NavTab[] = [
    { href: '/portail/home', label: 'Accueil', icon: Home },
    { href: '/portail/shipments', label: 'Colis', icon: Package },
    { href: '/portail/documents', label: 'Documents', icon: FolderOpen },
    { href: '/portail/messages', label: 'Messages', icon: MessageSquare },
    { href: '/portail/profile', label: 'Profil', icon: User },
  ]
  return (
    <>
      <div className="lg:hidden">
        <BottomNav tabs={tabs} />
      </div>
      <SidebarNav tabs={tabs} spaceLabel="Espace client" spaceHref="/portail/home" />
    </>
  )
}
