import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
const db = new PrismaClient()
const OTHER = process.env.OTHER_CLIENT
let u = await db.user.findUnique({ where: { email: 'e2e-client-b@test.hpph.net' } })
if (!u) {
  await db.user.create({ data: { email: 'e2e-client-b@test.hpph.net', passwordHash: await bcrypt.hash('E2eB!2026x', 10), name: 'E2E B', role: 'CLIENT', clientId: OTHER } })
}
console.log('ok')
await db.$disconnect()
