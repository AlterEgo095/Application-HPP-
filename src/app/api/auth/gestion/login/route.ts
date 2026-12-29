/** Login STAFF (gestion) : ADMIN (TOTP obligatoire), COMMERCIAL, OPERATIONS. */
import { NextRequest, NextResponse } from 'next/server'
import { generateSecret, verifySync, generateURI } from 'otplib'
import { createHash, randomBytes } from 'crypto'
import { z } from 'zod'
import { db } from '@/lib/db'
import { verifyPassword, createSessionCookies } from '@/lib/hpp-auth'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
})

const STAFF_ROLES = ['ADMIN', 'COMMERCIAL', 'OPERATIONS']

function remainingBackupCodes(hashList: string, code: string): string[] | null {
  try {
    const hashes: { hash: string }[] = JSON.parse(hashList)
    const h = createHash('sha256').update(code).digest('hex')
    const hit = hashes.find((x) => x.hash === h)
    if (!hit) return null
    return hashes.filter((x) => x !== hit).map((x) => x.hash)
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req)
  if (!(await checkRateLimit('auth-login', ip))) {
    return NextResponse.json({ error: 'Trop de tentatives. Réessayez dans une minute.' }, { status: 429 })
  }
  const body = await req.json().catch(() => null)
  const parsed = schema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  const { email, password, totpCode } = parsed.data

  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } })
  if (!user || !STAFF_ROLES.includes(user.role) || !user.isActive) {
    await writeAuditLog({ action: 'LOGIN_FAILED', entity: 'USER', meta: { email, scope: 'GESTION' }, ip })
    return NextResponse.json({ error: 'Identifiants invalides' }, { status: 401 })
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    await writeAuditLog({ actorId: user.id, action: 'LOGIN_FAILED', entity: 'USER', meta: { scope: 'GESTION' }, ip })
    return NextResponse.json({ error: 'Identifiants invalides' }, { status: 401 })
  }

  // --- TOTP STAFF (D5 Phase 1 pour ADMIN ; Phase 6 étend à COMMERCIAL/OPERATIONS) ---
  if (STAFF_ROLES.includes(user.role)) {
    if (!user.totpSecret) {
      // Enrôlement à la 1re connexion : secret + 6 codes de secours, sans session
      const secret = generateSecret()
      // Codes de secours crypto-aléatoires (8 hex) — générés via randomBytes (audit A-1)
      const backupCodes = Array.from({ length: 6 }, () => randomBytes(4).toString('hex').toUpperCase())
      await db.user.update({
        where: { id: user.id },
        data: {
          totpSecret: secret,
          backupCodes: JSON.stringify(backupCodes.map((c) => ({ hash: createHash('sha256').update(c).digest('hex') }))),
        },
      })
      const otpauth = generateURI({ strategy: 'totp', secret, issuer: 'HPP Gestion', label: email })
      await writeAuditLog({ actorId: user.id, action: 'TOTP_ENROLL_START', entity: 'USER', entityId: user.id, ip })
      return NextResponse.json({
        ok: false,
        totpEnrollment: { secret, otpauth, backupCodes },
        message: 'Second facteur requis (staff). Enregistrez la clé dans votre application authentifiante puis validez un code.',
      })
    }
    if (!totpCode) {
      return NextResponse.json({ ok: false, totpRequired: true, message: 'Code TOTP requis.' }, { status: 401 })
    }
    let totpOk = false
    try {
      const result = verifySync({ token: totpCode.trim().replace(/\s+/g, ''), secret: user.totpSecret })
      totpOk = result.valid
    } catch {
      totpOk = false
    }
    if (!totpOk && user.backupCodes) {
      const remaining = remainingBackupCodes(user.backupCodes, totpCode.trim().toUpperCase())
      if (remaining) {
        await db.user.update({ where: { id: user.id }, data: { backupCodes: JSON.stringify(remaining.map((h) => ({ hash: h }))) } })
        totpOk = true
      }
    }
    if (!totpOk) {
      await writeAuditLog({ actorId: user.id, action: 'TOTP_FAILED', entity: 'USER', entityId: user.id, ip })
      return NextResponse.json({ ok: false, totpRequired: true, error: 'Code TOTP invalide.' }, { status: 401 })
    }
  }

  await createSessionCookies(user.id, user.role, 'GESTION')
  // Phase 7.5 : traçabilité dernière connexion (GAP-ADMIN-1)
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), lastLoginIp: ip } })
  await writeAuditLog({ actorId: user.id, actorRole: user.role, action: 'LOGIN', entity: 'USER', entityId: user.id, ip })
  return NextResponse.json({ ok: true, role: user.role, redirect: '/gestion/dashboard' })
}
