/**
 * BREAK_GLASS.md — Procédure d'accès ADMIN (hpph.net), exécution locale.
 * scripts/admin-access-reset.ts  (bun scripts/admin-access-reset.ts)
 *
 * 1) Réinitialise le compte ADMIN principal  : admin@hpph.net
 * 2) Crée/réinitialise le compte de secours  : admin-audit@hpph.net
 *
 * Aucun mot de passe n'est écrit dans un fichier ni dans l'AuditLog :
 * ils sont imprimés UNE SEULE fois dans le bloc CREDENTIALS_PRINT_ONCE.
 *
 * Mode annexe (utilisé par un autre agent) :
 *   bun scripts/admin-access-reset.ts --totp-clear-only email@x
 *   → totpSecret=null + backupCodes=null uniquement (pas de mot de passe,
 *     pas d'incrément tokenVersion) + entrée d'audit dédiée.
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'crypto'

const prisma = new PrismaClient()

const ADMIN_EMAIL = 'admin@hpph.net'
const AUDIT_EMAIL = 'admin-audit@hpph.net'

/** Génère un mot de passe 20 chars (base64url) contenant les 4 classes
 *  (majuscule, minuscule, chiffre, symbole parmi [-_]) et ne commençant
 *  ni ne finissant pas par '-' ou '_'. */
function genPass(): string {
  for (;;) {
    const p = randomBytes(32).toString('base64url').slice(0, 20)
    const hasUpper = /[A-Z]/.test(p)
    const hasLower = /[a-z]/.test(p)
    const hasDigit = /[0-9]/.test(p)
    const hasSymbol = /[-_]/.test(p)
    const edgesOk = !/^[-_]/.test(p) && !/[-_]$/.test(p)
    if (hasUpper && hasLower && hasDigit && hasSymbol && edgesOk) return p
  }
}

function mask(v: string | null | undefined): string {
  return v === null || v === undefined || v === '' ? 'null' : 'SET'
}

/** Journal d'audit — miroir de writeAuditLog (src/lib/hpp-audit.ts) sans import d'@/lib/db. */
async function audit(e: {
  actorId?: string | null
  actorRole?: string | null
  action: string
  entity: string
  entityId?: string | null
  meta?: Record<string, unknown>
}) {
  await prisma.auditLog.create({
    data: {
      actorId: e.actorId ?? null,
      actorRole: e.actorRole ?? null,
      action: e.action,
      entity: e.entity,
      entityId: e.entityId ?? null,
      meta: e.meta ? JSON.stringify(e.meta) : undefined,
    },
  })
}

async function printState(emails: string[]) {
  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    orderBy: { email: 'asc' },
  })
  for (const u of users) {
    const rt = await prisma.refreshToken.count({ where: { userId: u.id } })
    console.log(
      `- ${u.email}\n` +
        `    role=${u.role}  isActive=${u.isActive}  tokenVersion=${u.tokenVersion}\n` +
        `    totpSecret=${mask(u.totpSecret)}  backupCodes=${mask(u.backupCodes)}\n` +
        `    refreshTokens=${rt}  createdAt=${u.createdAt.toISOString()}`
    )
  }
  return users
}

/** Mode --totp-clear-only <email> : purge 2FA uniquement (délégation post-smoke). */
async function totpClearOnly(email: string | undefined) {
  if (!email) {
    console.error('ERREUR: --totp-clear-only exige un email en argument.')
    process.exit(1)
  }
  console.log(`=== BREAK_GLASS — TOTP clear only (${email}) ===`)
  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    console.error(`ERREUR: utilisateur introuvable: ${email}`)
    process.exit(1)
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { totpSecret: null, backupCodes: null },
  })
  await audit({
    actorRole: 'SYSTEM',
    action: 'ADMIN_TOTP_RESET',
    entity: 'USER',
    entityId: user.id,
    meta: { reason: 'Post-smoke cleanup — enrôlement différé à la 1re connexion direction' },
  })
  console.log(`[OK] totpSecret=null, backupCodes=null pour ${email} (tokenVersion inchangé: ${user.tokenVersion})`)
  console.log(`[OK] audit ADMIN_TOTP_RESET écrit (entityId=${user.id})`)
  console.log('--- État final ---')
  await printState([email])
}

/** Procédure complète BREAK_GLASS (mot de passe principal + compte de secours). */
async function fullReset() {
  console.log('=== BREAK_GLASS — réinitialisation accès ADMIN (hpph.net) ===')

  // [1] Deux mots de passe indépendants, garantis distincts.
  let p1 = genPass()
  let p2 = genPass()
  let regen = 0
  while (p2 === p1) {
    p2 = genPass()
    regen++
  }
  console.log(
    `[1/6] Mots de passe générés: p1 (${p1.length} car., 4 classes), p2 (${p2.length} car., 4 classes), distincts=${p1 !== p2}` +
      (regen > 0 ? ` (régénérations: ${regen})` : '')
  )

  // [2] Compte ADMIN principal.
  const admin = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } })
  let adminId: string
  let adminTv: number
  if (!admin) {
    const created = await prisma.user.create({
      data: {
        email: ADMIN_EMAIL,
        passwordHash: bcrypt.hashSync(p1, 10),
        name: 'Direction HPP',
        role: 'ADMIN',
        isActive: true,
        totpSecret: null,
        backupCodes: null,
      },
    })
    adminId = created.id
    adminTv = created.tokenVersion
    console.log(`[2/6] Compte ADMIN principal ABSENT → créé (id=${adminId}, tokenVersion=${adminTv})`)
  } else {
    adminId = admin.id
    const updated = await prisma.user.update({
      where: { id: admin.id },
      data: {
        passwordHash: bcrypt.hashSync(p1, 10),
        tokenVersion: { increment: 1 },
        totpSecret: null,
        backupCodes: null,
        lastLoginAt: null,
        lastLoginIp: null,
        isActive: true,
        deactivatedAt: null,
        deactivatedBy: null,
        deactivationReason: null,
      },
    })
    adminTv = updated.tokenVersion
    console.log(`[2/6] Compte ADMIN principal trouvé (id=${adminId}) → mot de passe réinitialisé, tokenVersion=${adminTv}, TOTP/codes/sessions purgés, compte réactivé`)
  }

  // [3] Purge sessions (refresh tokens) + clés biométriques WebAuthn.
  const delRt = await prisma.refreshToken.deleteMany({ where: { userId: adminId } })
  const delWa = await prisma.webAuthnCredential.deleteMany({ where: { userId: adminId } })
  console.log(`[3/6] Sessions invalidées: RefreshToken supprimés=${delRt.count}, WebAuthnCredential supprimées=${delWa.count}`)

  // [4] Compte de secours ADMIN (upsert).
  const backupExisted = (await prisma.user.findUnique({ where: { email: AUDIT_EMAIL } })) !== null
  const backup = await prisma.user.upsert({
    where: { email: AUDIT_EMAIL },
    create: {
      email: AUDIT_EMAIL,
      passwordHash: bcrypt.hashSync(p2, 10),
      name: 'Direction HPP — Audit',
      role: 'ADMIN',
      isActive: true,
      totpSecret: null,
      backupCodes: null,
    },
    update: {
      passwordHash: bcrypt.hashSync(p2, 10),
      tokenVersion: { increment: 1 },
      totpSecret: null,
      backupCodes: null,
      isActive: true,
    },
  })
  const delRtB = await prisma.refreshToken.deleteMany({ where: { userId: backup.id } })
  const backupVerb = backupExisted ? 'déjà présent → réinitialisé' : 'créé'
  console.log(
    `[4/6] Compte de secours ${AUDIT_EMAIL} ${backupVerb} (id=${backup.id}, tokenVersion=${backup.tokenVersion}, refreshTokens purgés=${delRtB.count})`
  )

  // [5] Journal d'audit (aucune donnée d'identifiant dans meta).
  await audit({
    actorId: null,
    actorRole: 'SYSTEM',
    action: 'ADMIN_PASSWORD_RESET',
    entity: 'USER',
    entityId: adminId,
    meta: { reason: 'Direction audit access', tokenVersion: adminTv },
  })
  await audit({
    actorId: null,
    actorRole: 'SYSTEM',
    action: 'ADMIN_TOTP_RESET',
    entity: 'USER',
    entityId: adminId,
    meta: { reason: 'Direction audit access' },
  })
  await audit({
    actorId: null,
    actorRole: 'SYSTEM',
    action: 'ADMIN_CREATED',
    entity: 'USER',
    entityId: backup.id,
    meta: { role: 'ADMIN', reason: 'Direction audit access — compte de secours' },
  })
  console.log('[5/6] 3 entrées AuditLog écrites (ADMIN_PASSWORD_RESET, ADMIN_TOTP_RESET, ADMIN_CREATED)')

  // [6] État final + 5 derniers logs + vérification bcrypt (lecture seule).
  console.log('[6/6] État final:')
  const stateUsers = await printState([ADMIN_EMAIL, AUDIT_EMAIL])

  const lastLogs = await prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5,
  })
  console.log('--- 5 derniers AuditLog ---')
  for (const l of lastLogs) {
    console.log(`- ${l.createdAt.toISOString()}  action=${l.action}  actorRole=${l.actorRole ?? 'null'}  entityId=${(l.entityId ?? 'null').slice(0, 8)}`)
  }

  console.log('--- Vérification bcrypt (sanity) ---')
  for (const u of stateUsers) {
    const expected = u.email === ADMIN_EMAIL ? p1 : p2
    const ok = bcrypt.compareSync(expected, u.passwordHash)
    console.log(`- ${u.email}: ${ok ? 'MATCH_OK' : 'MISMATCH'}`)
  }

  // Livrable unique pour la direction — impression écran uniquement, jamais fichier.
  console.log('==================== CREDENTIALS_PRINT_ONCE ====================')
  console.log(`${ADMIN_EMAIL} : ${p1}`)
  console.log(`${AUDIT_EMAIL} : ${p2}`)
  console.log('================================================================')
  console.log('(À communiquer à la direction HPP puis effacer cet affichage — les mots de passe ne sont stockés nulle part.)')
}

async function main() {
  const args = process.argv.slice(2)
  const flagIdx = args.indexOf('--totp-clear-only')
  if (flagIdx !== -1) {
    await totpClearOnly(args[flagIdx + 1])
  } else {
    await fullReset()
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error('[BREAK_GLASS] ÉCHEC:', err)
    await prisma.$disconnect()
    process.exit(1)
  })
