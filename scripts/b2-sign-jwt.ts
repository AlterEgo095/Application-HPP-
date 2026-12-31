/**
 * 8K-B2 — signe un JWT ADMIN local pour la preuve curl kill switch.
 * Usage : npx tsx scripts/b2-sign-jwt.ts <userId>
 * Le HPP_AUTH_SECRET doit matcher celui du serveur local (env).
 */
import { signAccessToken } from '@/lib/hpp-auth'

async function main() {
  const userId = process.argv[2]
  if (!userId) throw new Error('userId requis')
  const jwt = await signAccessToken({ sub: userId, role: 'ADMIN', clientId: undefined, scope: 'GESTION', ver: 0 })
  process.stdout.write(jwt)
}

void main()
