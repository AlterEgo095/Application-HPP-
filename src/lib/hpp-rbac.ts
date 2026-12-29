/**
 * RBAC serveur (§7.3 / RBAC_MATRIX) — garde-fous pour les route handlers.
 * withGestion(roles) : session STAFF requise. withPortail : session CLIENT requise,
 * avec injection obligatoire du clientId (withClientScope).
 */
import { NextResponse } from 'next/server'
import { getSession, type SessionPayload, type Scope } from '@/lib/hpp-auth'
import { clientIp } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'

export const STAFF_ROLES = ['ADMIN', 'COMMERCIAL', 'OPERATIONS'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

export interface Guard<T> {
  ok: true
  session: T
  ip: string
}
export interface GuardFail {
  ok: false
  res: NextResponse
}

export async function withGestion(roles?: StaffRole[]): Promise<Guard<SessionPayload> | GuardFail> {
  const session = await getSession('GESTION')
  const ip = 'server'
  if (!session) {
    return { ok: false, res: NextResponse.json({ error: 'Authentification requise' }, { status: 401 }) }
  }
  if (!STAFF_ROLES.includes(session.role as StaffRole)) {
    await writeAuditLog({
      actorId: session.sub,
      actorRole: session.role,
      action: 'SCOPE_VIOLATION',
      entity: 'GESTION_ACCESS',
      meta: { needed: roles ?? 'any-staff' },
    })
    return { ok: false, res: NextResponse.json({ error: 'Accès refusé' }, { status: 403 }) }
  }
  if (roles && !roles.includes(session.role as StaffRole)) {
    await writeAuditLog({
      actorId: session.sub,
      actorRole: session.role,
      action: 'SCOPE_VIOLATION',
      entity: 'GESTION_ROLE',
      meta: { needed: roles, have: session.role },
    })
    return { ok: false, res: NextResponse.json({ error: 'Accès refusé pour ce rôle' }, { status: 403 }) }
  }
  return { ok: true, session, ip }
}

export interface PortailSession {
  session: SessionPayload
  clientId: string
}

/**
 * withClientScope — session CLIENT + injection du clientId de session.
 * Toute requête portail sur un modèle client-facing DOIT passer ici (§7.3).
 */
export async function withClientScope(): Promise<Guard<PortailSession> | GuardFail> {
  const session = await getSession('PORTAIL')
  const ip = 'server'
  if (!session) {
    return { ok: false, res: NextResponse.json({ error: 'Authentification requise' }, { status: 401 }) }
  }
  if (session.role !== 'CLIENT' || !session.clientId) {
    await writeAuditLog({
      actorId: session.sub,
      actorRole: session.role,
      action: 'SCOPE_VIOLATION',
      entity: 'PORTAIL_ACCESS',
    })
    return { ok: false, res: NextResponse.json({ error: 'Accès client requis' }, { status: 403 }) }
  }
  return { ok: true, session: { session, clientId: session.clientId }, ip }
}

export interface AnySession {
  session: SessionPayload
  scope: Scope
  clientId?: string
}

/** withAnySession — accepte PORTAIL (CLIENT) OU GESTION (staff). Pour les endpoints partagés (push subscribe Phase 6.5). */
export async function withAnySession(): Promise<Guard<AnySession> | GuardFail> {
  const portail = await getSession('PORTAIL')
  if (portail && portail.role === 'CLIENT' && portail.clientId) {
    return { ok: true, session: { session: portail, scope: 'PORTAIL', clientId: portail.clientId }, ip: 'server' }
  }
  const gestion = await getSession('GESTION')
  if (gestion && STAFF_ROLES.includes(gestion.role as StaffRole)) {
    return { ok: true, session: { session: gestion, scope: 'GESTION' }, ip: 'server' }
  }
  return { ok: false, res: NextResponse.json({ error: 'Authentification requise' }, { status: 401 }) }
}
