/**
 * Phase 6.5 — Web Push (scénarios 4-5).
 * P6-4 subscribe (payload VAPID-shaped, clés P-256 réelles) → 201, subscription en DB,
 *       puis « push test » réel : sendPushToUser (lib serveur) → mock HTTPS local répond 200
 *       → summary.sent=1 + requête VAPID reçue par l'endpoint.
 * P6-5 endpoint expiré (410) → summary.expired=1 → subscription SUPPRIMÉE de la DB.
 *
 * Écart documenté : il n'existe aucune route « POST /notifications/test » côté serveur ;
 * l'équivalent le plus proche est d'invoquer directement la lib serveur hpp-push.ts
 * (sendPushToUser) dans le process de test avec des clés VAPID générées, un mock
 * HTTPS auto-signé et de vraies clés de subscription P-256 (chiffrement réel web-push).
 * Le serveur dev n'a pas de clés VAPID : ses pushes fire-and-forget restent no-op.
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0' // mock HTTPS auto-signé (process de test uniquement)

import { test, expect } from '@playwright/test'
import https from 'https'
import { webpush, pushModule } from '../p7/push-mock'
import {
  p7Session, p7CloseSessions, P7Cleaner, prisma, fakePushKeys,
  PUSH_TLS_KEY_PEM, PUSH_TLS_CERT_PEM,
} from '../p7/helpers'

const cleaner = new P7Cleaner()

interface MockServer {
  port: number
  close(): Promise<void>
  received: { url: string; authorization: string; body: string }[]
}

/** Serveur HTTPS local : répond `status` et enregistre les requêtes reçues. */
function startMock(status: number): Promise<MockServer> {
  return new Promise((resolve) => {
    const received: MockServer['received'] = []
    const srv = https.createServer({ key: PUSH_TLS_KEY_PEM, cert: PUSH_TLS_CERT_PEM }, (req, res) => {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        received.push({ url: req.url ?? '', authorization: req.headers.authorization ?? '', body })
        res.writeHead(status)
        res.end()
      })
    })
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port
      resolve({
        port,
        received,
        close: () => new Promise((r) => srv.close(() => r())),
      })
    })
  })
}

test.describe.serial('Phase 6.5 — Web Push', () => {
  let clientA: Awaited<ReturnType<typeof p7Session>>

  test.beforeAll(async ({ browser }) => {
    clientA = await p7Session(browser, 'clientA')
    // clés VAPID pour la lib serveur utilisée dans CE process de test
    const keys = webpush.generateVAPIDKeys()
    process.env.HPP_VAPID_PUBLIC = keys.publicKey
    process.env.HPP_VAPID_PRIVATE = keys.privateKey
    process.env.HPP_VAPID_SUBJECT = 'mailto:p7test@hpph.net'
  })

  test('P6-4 — subscribe → 201 + DB + push test réellement livrée (mock 200)', async () => {
    const mock = await startMock(200)
    try {
      const keys = fakePushKeys()
      const endpoint = `https://127.0.0.1:${mock.port}/p7/sub-ok`
      const res = await clientA.request.post('/api/portail/notifications/subscribe', {
        data: { endpoint, keys, device: 'P7TEST-desktop' },
      })
      expect(res.status()).toBe(201)
      const { id } = (await res.json()) as { id: string }

      // subscription en DB, rattachée au user A
      const sub = await prisma().pushSubscription.findUnique({ where: { endpoint } })
      expect(sub).toBeTruthy()
      expect(sub!.id).toBe(id)
      expect(sub!.userId).toBe(clientA.userId)
      expect(sub!.device).toBe('P7TEST-desktop')

      // clé publique VAPID exposée (auth obligatoire) — en dev sans clés serveur :
      // 500 VAPID_NOT_CONFIGURED (comportement documenté) ; avec clés → { publicKey }
      const vapid = await clientA.request.get('/api/portail/notifications/vapid-public')
      expect([200, 500]).toContain(vapid.status())
      if (vapid.status() === 200) {
        expect(((await vapid.json()) as { publicKey: string }).publicKey.length).toBeGreaterThan(40)
      } else {
        expect(((await vapid.json()) as { error: string }).error).toBe('VAPID_NOT_CONFIGURED')
      }

      // « POST test » = envoi réel via la lib serveur (chiffrement web-push réel)
      const summary = await pushModule.sendPushToUser(clientA.userId, {
        title: 'P7TEST push', body: 'Notification de test e2e', url: '/portail/home',
      })
      expect(summary.sent).toBe(1)
      expect(summary.expired).toBe(0)
      expect(mock.received).toHaveLength(1)
      // RFC 8292 : scheme « WebPush » (aesgcm) ou « vapid » (aes128gcm, web-push v4)
      expect(mock.received[0].authorization.toLowerCase()).toMatch(/^(webpush |vapid )/)
      // le payload est CHIFFRÉ (aes128gcm) côté endpoint — on vérifie sa présence,
      // le contenu en clair n'est lisible que par le navigateur (clé P-256 de la sub)
      expect(mock.received[0].body.length).toBeGreaterThan(64)

      // lastSeenAt mis à jour → subscription toujours en DB
      const still = await prisma().pushSubscription.findUnique({ where: { endpoint } })
      expect(still).toBeTruthy()
    } finally {
      await mock.close()
    }
  })

  test('P6-5 — push 410 (endpoint expiré) → subscription supprimée automatiquement', async () => {
    const mock = await startMock(410)
    try {
      const keys = fakePushKeys()
      const endpoint = `https://127.0.0.1:${mock.port}/p7/sub-gone`
      const res = await clientA.request.post('/api/portail/notifications/subscribe', {
        data: { endpoint, keys, device: 'P7TEST-expired' },
      })
      expect(res.status()).toBe(201)
      expect(await prisma().pushSubscription.findUnique({ where: { endpoint } })).toBeTruthy()

      const summary = await pushModule.sendPushToUser(clientA.userId, { title: 'P7TEST push', body: 'gone' })
      expect(summary.expired).toBe(1)
      expect(summary.sent).toBe(0)
      expect(mock.received).toHaveLength(1)

      // hygiène auto : la subscription n'existe plus en DB
      const gone = await prisma().pushSubscription.findUnique({ where: { endpoint } })
      expect(gone).toBeNull()
    } finally {
      await mock.close()
    }
  })

  test.afterAll(async () => {
    // purge des subscriptions de test + notifications du client A créées par la suite
    await prisma().pushSubscription.deleteMany({ where: { userId: clientA.userId, device: { startsWith: 'P7TEST' } } })
    await cleaner.flushNotificationsFor([clientA.clientId ?? ''])
    await cleaner.flush()
    await p7CloseSessions()
  })
})
