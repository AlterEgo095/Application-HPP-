import { redirect } from 'next/navigation'
import { getSession } from '@/lib/hpp-auth'
import { getDashboardData } from '@/lib/hpp-dashboard'
import { GestionDashboardView } from '@/components/hpp/gestion-dashboard-view'

/** /gestion/dashboard — RSC : données SSR (LCP = FCP), garde session, Phase 2 §3.4. */
export const dynamic = 'force-dynamic'

export default async function GestionDashboardPage() {
  const session = await getSession('GESTION')
  if (!session) redirect('/login?scope=gestion')
  const data = await getDashboardData(session.sub, session.role === 'ADMIN')
  return <GestionDashboardView initial={data} userId={session.sub} role={session.role} />
}
