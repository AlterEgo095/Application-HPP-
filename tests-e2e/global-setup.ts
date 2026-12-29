/**
 * Global setup Playwright — login API (TOTP déterministe).
 * Le COMMERCIAL de test reçoit un secret TOTP FIXE (COMMERCIAL_TOTP_SECRET,
 * posé via Prisma) → tous les logins staff par API (global-setup, specs 06+)
 * génèrent le code avec otplib sans jamais ré-enrôler ni reset mid-suite.
 * Un seul login réussi → storageState partagé par tous les tests.
 */
import { chromium, type FullConfig, type BrowserContext } from '@playwright/test'
import { generateSync } from 'otplib'
import { COMMERCIAL_TOTP_SECRET } from './helpers-p75'

const EMAIL = 'commercial@hpph.net'
const PASSWORD = 'HppCommercial2026!'

type LoginData = { ok?: boolean; totpEnrollment?: { secret: string } | null; totpRequired?: boolean }

/** Pose le secret TOTP fixe du commercial (idempotent). */
async function ensureCommercialTotpSecret() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    await db.user.update({
      where: { email: EMAIL },
      data: { totpSecret: COMMERCIAL_TOTP_SECRET, backupCodes: null },
    })
  } finally {
    await db.$disconnect()
  }
}

async function postLogin(context: BrowserContext, extra: { totpCode?: string }) {
  const res = await context.request.post('/api/auth/gestion/login', {
    data: { email: EMAIL, password: PASSWORD, ...extra },
  })
  const data = (await res.json().catch(() => ({}))) as LoginData
  return { res, data }
}

async function globalSetup(config: FullConfig) {
  const { storageState, baseURL } = config.projects[0].use as { storageState?: string; baseURL?: string }
  if (!storageState || !baseURL) throw new Error('storageState/baseURL requis')

  // 1. secret TOTP déterministe (le tokenVersion n'est PAS incrémenté ici —
  //    les sessions existantes restent valables)
  await ensureCommercialTotpSecret()

  const browser = await chromium.launch()
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    locale: 'fr-FR',
  })

  // 2. login avec le code du secret fixe
  let { res, data } = await postLogin(context, { totpCode: generateSync({ secret: COMMERCIAL_TOTP_SECRET }) })

  // 3. si la DB avait un autre état (secret null → enrollment) : une passe de rattrapage
  if (!data.ok && (data.totpEnrollment || data.totpRequired)) {
    await ensureCommercialTotpSecret()
    await new Promise((r) => setTimeout(r, 1_100))
    ;({ res, data } = await postLogin(context, { totpCode: generateSync({ secret: COMMERCIAL_TOTP_SECRET }) }))
  }

  if (!res.ok() || !data.ok) {
    throw new Error(`login global COMMERCIAL → ${res.status()} ${JSON.stringify(data)}`)
  }

  await context.storageState({ path: storageState })
  await browser.close()
}

export default globalSetup
