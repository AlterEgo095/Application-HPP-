'use client'

/** Navigation bas d'écran staff — badge demandes nouvelles. */
import { useEffect, useState } from 'react'
import { LayoutDashboard, Inbox, Users, Briefcase, MoreHorizontal } from 'lucide-react'
import { BottomNav, type NavTab } from '@/components/hpp/bottom-nav'
import { SidebarNav } from '@/components/hpp/sidebar-nav'
import { api } from '@/lib/hpp-client'

export function GestionNav() {
  const [newRequests, setNewRequests] = useState(0)

  useEffect(() => {
    api<{ kpis: { newRequests: number } }>('/api/gestion/dashboard')
      .then((d) => setNewRequests(d.kpis.newRequests))
      .catch(() => {})
  }, [])

  const tabs: NavTab[] = [
    { href: '/gestion/dashboard', label: 'Tableau', icon: LayoutDashboard },
    { href: '/gestion/pipeline', label: 'Demandes', icon: Inbox, badge: newRequests },
    { href: '/gestion/clients', label: 'Clients', icon: Users },
    { href: '/gestion/my-clients', label: 'Portefeuille', icon: Briefcase },
    { href: '/gestion/more', label: 'Plus', icon: MoreHorizontal },
  ]
  return (
    <>
      <div className="lg:hidden">
        <BottomNav tabs={tabs} />
      </div>
      <SidebarNav tabs={tabs} spaceLabel="HPP Gestion" spaceHref="/gestion/dashboard" />
    </>
  )
}
