/** Staff : toutes les conversations clients — GET + filtre client optionnel. */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { listThreadsForStaff } from '@/lib/hpp-message-service'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const clientId = req.nextUrl.searchParams.get('clientId') ?? undefined
    const items = await listThreadsForStaff(clientId)
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}
