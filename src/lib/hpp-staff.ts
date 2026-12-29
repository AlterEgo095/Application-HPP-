/**
 * Phase 7.5 GAP-ADMIN-1 — Service gestion du staff (ADMIN).
 *
 * Règles absolues (interdits 2/3/4/9/10 du prompt) :
 * - Dernier ADMIN actif : impossible à désactiver ou rétrograder → 400 LAST_ADMIN_PROTECTION
 * - Self-deactivation interdite → 400 SELF_DEACTIVATION_FORBIDDEN
 * - Self-role-change interdite → 400 SELF_ROLE_CHANGE_FORBIDDEN
 * - Reset password : 16 chars, bcrypt, tokenVersion++ + révocation refresh tokens,
 *   retour en clair UNE SEULE FOIS (jamais stocké, jamais ré-exposé)
 * - Deactivate : tokenVersion++ + révocation refresh tokens + traçabilité
 *
 * D-P7.5-1 : `isActive` existant réutilisé (pas de doublon `active`).
 * D-P7.5-2 : sessions actives = RefreshToken non révoqués non expirés.
 */
import { randomBytes } from 'crypto'
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/hpp-auth'
import { writeAuditLog } from '@/lib/hpp-audit'
import { HttpError } from '@/lib/hpp-errors'

export const STAFF_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  lastLoginAt: true,
  lastLoginIp: true,
  deactivatedAt: true,
  deactivatedBy: true,
  deactivationReason: true,
  tokenVersion: true,
} as const

export type StaffRoleFilter = 'ADMIN' | 'COMMERCIAL' | 'OPERATIONS'

export interface ListStaffFilters {
  role?: StaffRoleFilter
  active?: boolean
  search?: string
  sort?: 'lastLogin' | 'name' | 'role'
}

/** Alphabet password temp : alphanum + symboles sûrs (sans caractères ambigus). */
const PW_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*+-?'

/** Génère un password temporaire 16 chars garantissant ≥1 majuscule, ≥1 minuscule, ≥1 chiffre, ≥1 symbole. */
export function generateTempPassword(len = 16): string {
  const buf = randomBytes(len)
  const chars: string[] = []
  // 4 classes garanties aux 4 premières positions
  chars.push('ABCDEFGHJKLMNPQRSTUVWXYZ'[buf[0] % 24])
  chars.push('abcdefghijkmnopqrstuvwxyz'[buf[1] % 24])
  chars.push('23456789'[buf[2] % 8])
  chars.push('!@#$%&*+-?'[buf[3] % 10])
  for (let i = 4; i < len; i++) chars.push(PW_ALPHABET[buf[i] % PW_ALPHABET.length])
  // shuffle déterministe côté crypto (Fisher-Yates avec randomBytes)
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBytes(1)[0] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** Nombre d'ADMINs actifs (hors le user exclu). */
export async function countActiveAdmins(excludeUserId?: string): Promise<number> {
  const n = await db.user.count({
    where: {
      role: 'ADMIN',
      isActive: true,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
  })
  return n
}

/** Récupère un user staff (jamais CLIENT) ou lève 404. */
async function getStaffOr404(id: string) {
  const user = await db.user.findFirst({
    where: { id, role: { in: ['ADMIN', 'COMMERCIAL', 'OPERATIONS'] } },
  })
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'Utilisateur introuvable')
  return user
}

export async function listStaff(filters: ListStaffFilters = {}) {
  const where = {
    role: { in: ['ADMIN', 'COMMERCIAL', 'OPERATIONS'] as string[] },
    ...(filters.role ? { role: filters.role } : {}),
    ...(filters.active !== undefined ? { isActive: filters.active } : {}),
    ...(filters.search
      ? {
          OR: [
            { name: { contains: filters.search } },
            { email: { contains: filters.search.toLowerCase() } },
          ],
        }
      : {}),
  }
  const orderBy =
    filters.sort === 'name'
      ? { name: 'asc' as const }
      : filters.sort === 'role'
        ? { role: 'asc' as const }
        : { lastLoginAt: 'desc' as const } // défaut : dernière connexion DESC (les null en dernier côté UI)
  const items = await db.user.findMany({ where, orderBy, select: STAFF_SELECT })
  return items
}

export async function createStaff(
  actor: { sub: string; role: string },
  data: { name: string; email: string; role: StaffRoleFilter; password?: string; mode?: 'TEMP_PASSWORD' | 'INVITATION' },
) {
  const email = data.email.toLowerCase()
  const exists = await db.user.findUnique({ where: { email } })
  if (exists) throw new HttpError(409, 'EMAIL_COLLISION', 'Email déjà utilisé')

  const mode = data.mode ?? 'TEMP_PASSWORD'
  if (mode === 'INVITATION') {
    // D-P7.5-3 : SMTP dormant → 503 avec fallback password temp côté UI
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_PASS)
    if (!smtpConfigured) {
      throw new HttpError(503, 'SMTP_DORMANT', 'SMTP non configuré — utilisez le mot de passe temporaire')
    }
  }

  const tempPassword = data.password && mode === 'TEMP_PASSWORD' ? undefined : generateTempPassword()
  const plain = tempPassword ?? (data.password as string)
  const user = await db.user.create({
    data: {
      name: data.name,
      email,
      passwordHash: await hashPassword(plain),
      role: data.role,
      isActive: true,
    },
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'STAFF_CREATED',
    entity: 'User',
    entityId: user.id,
    meta: { role: user.role, email: user.email, mode },
  })
  return { user, tempPassword }
}

export async function updateStaff(
  actor: { sub: string; role: string },
  id: string,
  data: { name?: string; email?: string; role?: StaffRoleFilter; phone?: string },
) {
  const target = await getStaffOr404(id)

  // Interdit 4 : un ADMIN ne peut pas se retirer son propre rôle ADMIN
  if (actor.sub === id && data.role && data.role !== 'ADMIN') {
    throw new HttpError(400, 'SELF_ROLE_CHANGE_FORBIDDEN', 'Vous ne pouvez pas modifier votre propre rôle ADMIN')
  }
  // Protection dernier ADMIN : rétrograder le dernier ADMIN actif est interdit
  if (target.role === 'ADMIN' && data.role && data.role !== 'ADMIN' && target.isActive) {
    const others = await countActiveAdmins(id)
    if (others === 0) {
      throw new HttpError(400, 'LAST_ADMIN_PROTECTION', 'Impossible de rétrograder le dernier ADMIN actif')
    }
  }
  if (data.email) {
    const email = data.email.toLowerCase()
    const collision = await db.user.findFirst({ where: { email, id: { not: id } } })
    if (collision) throw new HttpError(409, 'EMAIL_COLLISION', 'Email déjà utilisé')
  }

  const user = await db.user.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.email !== undefined ? { email: data.email.toLowerCase() } : {}),
      ...(data.phone !== undefined ? { phone: data.phone } : {}),
      ...(data.role !== undefined ? { role: data.role } : {}),
    },
    select: STAFF_SELECT,
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'STAFF_UPDATED',
    entity: 'User',
    entityId: id,
    meta: { changes: data },
  })
  return user
}

/** Reset password : password temp 16 chars, tokenVersion++, révocation totale, retour unique. */
export async function resetStaffPassword(actor: { sub: string; role: string }, id: string) {
  const target = await getStaffOr404(id)
  const tempPassword = generateTempPassword()
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: { passwordHash: await hashPassword(tempPassword), tokenVersion: { increment: 1 } },
    })
    await tx.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'STAFF_PASSWORD_RESET',
    entity: 'User',
    entityId: id,
    meta: { targetEmail: target.email },
  })
  return { tempPassword }
}

/** Désactivation : protections self + dernier ADMIN, tokenVersion++, révocation totale. */
export async function deactivateStaff(
  actor: { sub: string; role: string },
  id: string,
  reason: string,
) {
  const target = await getStaffOr404(id)
  if (!target.isActive) throw new HttpError(400, 'ALREADY_INACTIVE', 'Compte déjà désactivé')

  // Interdit 3 : self-deactivation
  if (actor.sub === id) {
    throw new HttpError(400, 'SELF_DEACTIVATION_FORBIDDEN', 'Vous ne pouvez pas désactiver votre propre compte')
  }
  // Interdit 2 : dernier ADMIN actif
  if (target.role === 'ADMIN') {
    const others = await countActiveAdmins(id)
    if (others === 0) {
      throw new HttpError(400, 'LAST_ADMIN_PROTECTION', 'Impossible de désactiver le dernier ADMIN actif')
    }
  }

  const user = await db.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id },
      data: {
        isActive: false,
        deactivatedAt: new Date(),
        deactivatedBy: actor.sub,
        deactivationReason: reason,
        tokenVersion: { increment: 1 },
      },
      select: STAFF_SELECT,
    })
    await tx.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    return u
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'STAFF_DEACTIVATED',
    entity: 'User',
    entityId: id,
    meta: { targetEmail: target.email, reason },
  })
  return user
}

/** Réactivation : tokenVersion++ (toute session résiduelle devient invalide). */
export async function reactivateStaff(actor: { sub: string; role: string }, id: string) {
  const target = await getStaffOr404(id)
  if (target.isActive) throw new HttpError(400, 'ALREADY_ACTIVE', 'Compte déjà actif')
  const user = await db.user.update({
    where: { id },
    data: {
      isActive: true,
      deactivatedAt: null,
      deactivatedBy: null,
      deactivationReason: null,
      tokenVersion: { increment: 1 },
    },
    select: STAFF_SELECT,
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'STAFF_REACTIVATED',
    entity: 'User',
    entityId: id,
    meta: { targetEmail: target.email },
  })
  return user
}

/** Détail staff : user + sessions actives (D-P7.5-2) + 10 dernières actions. */
export async function getStaffDetail(id: string) {
  const user = await getStaffOr404(id)
  const sessions = await db.refreshToken.findMany({
    where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true, expiresAt: true, scope: true },
  })
  const recentActions = await db.auditLog.findMany({
    where: { actorId: id },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { id: true, action: true, entity: true, entityId: true, createdAt: true },
  })
  return { user, sessions, recentActions }
}

/** Sessions actives d'un staff (device non tracé à la création — scope + dates affichés). */
export async function listStaffSessions(id: string) {
  await getStaffOr404(id)
  const sessions = await db.refreshToken.findMany({
    where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true, expiresAt: true, scope: true },
  })
  return sessions
}

/** Révoque UNE session précise d'un staff (la sienne ou celle d'un autre staff). */
export async function revokeStaffSession(actor: { sub: string; role: string }, userId: string, sessionId: string) {
  await getStaffOr404(userId)
  const session = await db.refreshToken.findFirst({
    where: { id: sessionId, userId, revokedAt: null },
  })
  if (!session) throw new HttpError(404, 'NOT_FOUND', 'Session introuvable ou déjà révoquée')
  await db.refreshToken.update({ where: { id: sessionId }, data: { revokedAt: new Date() } })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'STAFF_SESSION_REVOKED',
    entity: 'User',
    entityId: userId,
    meta: { sessionId },
  })
  return { ok: true }
}
