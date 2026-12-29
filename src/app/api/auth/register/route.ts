/** Inscription client → Client.status=PENDING + notification staff. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/hpp-auth'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'
import { notifyStaff } from '@/lib/hpp-notify'

const schema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  password: z.string().min(8).max(72),
  phone: z.string().min(6).max(24),
  company: z.string().max(120).optional(),
})

export async function POST(req: NextRequest) {
  const ip = clientIp(req)
  if (!(await checkRateLimit('auth-register', ip))) {
    return NextResponse.json({ error: 'Trop de tentatives. Réessayez plus tard.' }, { status: 429 })
  }
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Champs invalides', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    )
  }
  const { name, email, password, phone, company } = parsed.data
  const emailLower = email.toLowerCase()
  const exists = await db.client.findUnique({ where: { email: emailLower } })
  if (exists) {
    return NextResponse.json({ error: 'Un compte existe déjà avec cet email.' }, { status: 409 })
  }

  const client = await db.client.create({
    data: {
      name,
      email: emailLower,
      phone,
      company,
      status: 'PENDING',
      source: 'WEB',
    },
  })
  await db.user.create({
    data: {
      email: emailLower,
      passwordHash: await hashPassword(password),
      name,
      role: 'CLIENT',
      clientId: client.id,
    },
  })
  await notifyStaff({
    type: 'CLIENT_PENDING',
    title: 'Nouvelle inscription client à approuver',
    body: `${name} (${email}) — approuvez ou rejetez dans Gestion > Clients.`,
    meta: { clientId: client.id },
  })
  await writeAuditLog({ action: 'REGISTER', entity: 'CLIENT', entityId: client.id, ip })
  return NextResponse.json({
    ok: true,
    message: "Demande enregistrée. Votre compte sera actif après validation par HPP.",
  })
}
