/**
 * Phase 7.8 — complément coverage services support :
 * - hpp-storage : writeFrozenPdf (succès, PDF_ALREADY_FROZEN), sha256File,
 *   resolveStoredPath, relPath, roots env-overridables (dossier temporaire cleanup).
 * - hpp-tags : listGlobalTags (groupBy + counts), renameTagEverywhere avec couleur.
 * - hpp-client : daysAgo (string/Date/heure), api() contrats d'erreur via fetch stub.
 * - hpp-pipeline-transitions / hpp-commerce-transitions : branches de refus restantes.
 * - hpp-notify : file email (2 lignes), notifySafe/notifyStaffSafe ne lèvent jamais.
 * - hpp-push : sendPushSafe avale les erreurs (fire-and-forget).
 * - hpp-sse : intervalMs par défaut (2000 ms).
 * Aucun appel réseau réel : fetch est stubé, les SSE ferment sur maxDurationMs court.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// web-push mocké : setVapidDetails réel validerait des clés base64 fausses → throw
const webPushMock = vi.hoisted(() => ({
  sendNotification: vi.fn(async () => undefined),
  setVapidDetails: vi.fn(),
}))
vi.mock('web-push', () => webPushMock)
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, chmodSync, readdirSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createHash } from 'crypto'

import { uploadsRoot, invoicesRoot, ensureDir, relPath, writeFrozenPdf, sha256File, resolveStoredPath } from '@/lib/hpp-storage'
import { addTagToClient, listGlobalTags, renameTagEverywhere } from '@/lib/hpp-tags'
import { api, daysAgo } from '@/lib/hpp-client'
import { validateTransition, canTransition, isPipelineStatus } from '@/lib/hpp-pipeline-transitions'
import { assertInvoiceTransition } from '@/lib/hpp-commerce-transitions'
import { notify, notifySafe, notifyStaffSafe } from '@/lib/hpp-notify'
import { sendPushSafe } from '@/lib/hpp-push'
import { sseStream } from '@/lib/hpp-sse'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'

// ---------- storage ----------

describe('hpp-storage (Phase 7.8)', () => {
  let root: string
  const prevUpload = process.env.HPP_UPLOAD_DIR
  const prevInvoice = process.env.HPP_INVOICE_DIR

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'hpp-storage-78-'))
    process.env.HPP_UPLOAD_DIR = join(root, 'uploads')
    process.env.HPP_INVOICE_DIR = join(root, 'invoices')
  })

  afterEach(() => {
    // les fichiers figés sont chmod 0444 → re-déverrouiller avant rmSync
    // (les répertoires repassent en 0755 — le bit x est requis pour traverser)
    const unlock = (dir: string) => {
      if (!existsSync(dir)) return
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        try { chmodSync(p, e.isDirectory() ? 0o755 : 0o644) } catch { /* déjà parti */ }
        if (e.isDirectory()) unlock(p)
      }
    }
    unlock(root)
    rmSync(root, { recursive: true, force: true })
    if (prevUpload === undefined) delete process.env.HPP_UPLOAD_DIR
    else process.env.HPP_UPLOAD_DIR = prevUpload
    if (prevInvoice === undefined) delete process.env.HPP_INVOICE_DIR
    else process.env.HPP_INVOICE_DIR = prevInvoice
  })

  it('uploadsRoot / invoicesRoot honorent les env HPP_UPLOAD_DIR / HPP_INVOICE_DIR', () => {
    expect(uploadsRoot().endsWith(join('uploads'))).toBe(true)
    expect(invoicesRoot().endsWith(join('invoices'))).toBe(true)
  })

  it('ensureDir crée récursivement + relPath portable (séparateurs /)', () => {
    const dir = join(uploadsRoot(), 'c1', 'quote')
    ensureDir(dir)
    expect(existsSync(dir)).toBe(true)
    expect(relPath(uploadsRoot(), join(dir, 'a.pdf'))).toBe('c1/quote/a.pdf')
  })

  it('writeFrozenPdf : écrit, chmod lecture seule, sha256 du contenu', () => {
    const data = new TextEncoder().encode('%PDF-1.4 frozen test')
    const f = writeFrozenPdf(uploadsRoot(), 'c1/quote/doc.pdf', data)
    expect(f.relPath).toBe('c1/quote/doc.pdf')
    expect(f.sizeBytes).toBe(data.byteLength)
    expect(f.sha256).toBe(createHash('sha256').update(data).digest('hex'))
    expect(readFileSync(f.absPath).toString()).toBe(new TextDecoder().decode(data))
    const mode = statSync(f.absPath).mode & 0o777
    expect(mode & 0o222).toBe(0) // aucun bit d'écriture → immuabilité OS
  })

  it('réécriture d\u2019un chemin figé → 403 PDF_ALREADY_FROZEN (immuabilité OS)', () => {
    const data = new TextEncoder().encode('%PDF-first')
    writeFrozenPdf(uploadsRoot(), 'c2/quote/doc.pdf', data)
    expect(() => writeFrozenPdf(uploadsRoot(), 'c2/quote/doc.pdf', new TextEncoder().encode('%PDF-second')))
      .toThrow(/PDF existe déjà et est figé/)
  })

  it('sha256File : hash du fichier sur disque (vérification d\u2019altération)', () => {
    const p = join(root, 'plain.bin')
    writeFileSync(p, Buffer.from('contenu-de-test'))
    expect(sha256File(p)).toBe(createHash('sha256').update('contenu-de-test').digest('hex'))
  })

  it('resolveStoredPath : relatif → sous la racine, absolu → tel quel', () => {
    expect(resolveStoredPath('/base/root', 'a/b.pdf')).toBe(join('/base/root', 'a/b.pdf'))
    expect(resolveStoredPath('/base/root', '/abs/path.pdf')).toBe('/abs/path.pdf')
  })
})

// ---------- tags ----------

describe('hpp-tags — listGlobalTags + rename couleur (Phase 7.8)', () => {
  beforeEach(async () => {
    await cleanupDb()
  })

  it('listGlobalTags agrège par (tag,color) avec count d\u2019usage, tri desc', async () => {
    const staff = await db.user.create({ data: { email: 'tags78@test.hpp', passwordHash: 'x', name: 'T78', role: 'ADMIN' } })
    const c1 = await db.client.create({ data: { name: 'C1', email: 't1@x.cd', status: 'ACTIVE' } })
    const c2 = await db.client.create({ data: { name: 'C2', email: 't2@x.cd', status: 'ACTIVE' } })
    await addTagToClient(c1.id, 'VIP', '#FFB020', staff.id)
    await addTagToClient(c2.id, 'VIP', '#FFB020', staff.id)
    await addTagToClient(c1.id, 'Exportateur', '#00D4AA', staff.id)

    const list = await listGlobalTags()
    const vip = list.find((t) => t.tag === 'VIP')
    const exp = list.find((t) => t.tag === 'Exportateur')
    expect(vip).toEqual({ tag: 'VIP', color: '#FFB020', count: 2 })
    expect(exp).toEqual({ tag: 'Exportateur', color: '#00D4AA', count: 1 })
    // tri desc par count
    expect(list[0].count).toBeGreaterThanOrEqual(list[list.length - 1].count)
  })

  it('listGlobalTags vide → []', async () => {
    await expect(listGlobalTags()).resolves.toEqual([])
  })

  it('renameTagEverywhere avec couleur optionnelle : tag + couleur propagés', async () => {
    const staff = await db.user.create({ data: { email: 'tags78b@test.hpp', passwordHash: 'x', name: 'T78b', role: 'ADMIN' } })
    const c1 = await db.client.create({ data: { name: 'C1b', email: 't3@x.cd', status: 'ACTIVE' } })
    await addTagToClient(c1.id, 'Prospect chaud', '#FF6B35', staff.id)
    const r = await renameTagEverywhere('Prospect chaud', 'Prospect tiède', '#7C3AED')
    expect(r.updated).toBe(1)
    expect(r.removedDuplicates).toBe(0)
    const row = await db.clientTag.findFirstOrThrow({ where: { clientId: c1.id } })
    expect(row.tag).toBe('Prospect tiède')
    expect(row.color).toBe('#7C3AED')
  })

  it('renameTagEverywhere sans couleur : la couleur existante est conservée', async () => {
    const staff = await db.user.create({ data: { email: 'tags78c@test.hpp', passwordHash: 'x', name: 'T78c', role: 'ADMIN' } })
    const c1 = await db.client.create({ data: { name: 'C1c', email: 't4@x.cd', status: 'ACTIVE' } })
    await addTagToClient(c1.id, 'Inactif', '#94A3B8', staff.id)
    await renameTagEverywhere('Inactif', 'Dormant')
    const row = await db.clientTag.findFirstOrThrow({ where: { clientId: c1.id } })
    expect(row.tag).toBe('Dormant')
    expect(row.color).toBe('#94A3B8')
  })
})

// ---------- hpp-client ----------

describe('hpp-client — daysAgo (Phase 7.8)', () => {
  it('écarts en jours : Date, string ISO, arrondi plancher, futur négatif', () => {
    const now = new Date('2026-03-10T12:00:00Z')
    expect(daysAgo(new Date('2026-03-07T12:00:00Z'), now)).toBe(3)
    expect(daysAgo('2026-03-07T12:00:00Z', now)).toBe(3)
    expect(daysAgo(new Date('2026-03-10T11:30:00Z'), now)).toBe(0) // < 24 h → 0
    expect(daysAgo(new Date('2026-03-12T12:00:00Z'), now)).toBe(-2) // futur → négatif
  })
})

describe('hpp-client — api() contrats (fetch stubé, Phase 7.8)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    delete (globalThis as { window?: unknown }).window
  })

  it('réponse ok → JSON typé retourné', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, items: [1] }), { status: 200 })))
    const r = await api<{ ok: boolean; items: number[] }>('/api/x')
    expect(r).toEqual({ ok: true, items: [1] })
  })

  it('erreur 401 avec window → redirect /login + throw message serveur', async () => {
    const windowStub = { location: { href: '' } }
    Object.defineProperty(globalThis, 'window', { value: windowStub, configurable: true, writable: true })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Session expirée' }), { status: 401 })))
    await expect(api('/api/x')).rejects.toThrow('Session expirée')
    expect(windowStub.location.href).toBe('/login')
  })

  it('erreur 400 sans JSON → message générique "Erreur 400"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not json', { status: 400 })))
    await expect(api('/api/x')).rejects.toThrow('Erreur 400')
  })
})

// ---------- transitions ----------

describe('machines à états — branches de refus (Phase 7.8)', () => {
  it('validateTransition : statut inconnu → { ok:false, message "Statut inconnu" }', () => {
    expect(validateTransition('FOO', 'NEW')).toEqual({ ok: false, message: 'Statut inconnu' })
    expect(validateTransition('NEW', 'BAR')).toEqual({ ok: false, message: 'Statut inconnu' })
  })

  it('canTransition + isPipelineStatus : cohérence machine pipeline', () => {
    expect(isPipelineStatus('NEW')).toBe(true)
    expect(isPipelineStatus('nope')).toBe(false)
    expect(canTransition('NEW', 'TRIAGED')).toBe(true)
    expect(canTransition('ARCHIVED', 'NEW')).toBe(false)
    expect(canTransition('NEW', 'CONVERTED')).toBe(false)
  })

  it('assertInvoiceTransition : transition hors machine → 400 INVALID_TRANSITION', () => {
    expect(() => assertInvoiceTransition('ISSUED', 'ISSUED')).toThrow(/Transition de facture impossible/)
    expect(() => assertInvoiceTransition('VOID', 'ISSUED')).toThrow(/Transition de facture impossible/)
    expect(() => assertInvoiceTransition('DRAFT', 'ISSUED')).not.toThrow()
  })
})

// ---------- notify ----------

describe('hpp-notify — file email + résilience (Phase 7.8)', () => {
  beforeEach(async () => {
    await cleanupDb()
  })

  it('notify avec email → 2 lignes : IN_APP SENT + EMAIL PENDING', async () => {
    const c = await db.client.create({ data: { name: 'Notify78', email: 'n78@x.cd', status: 'ACTIVE' } })
    await notify({
      clientId: c.id,
      type: 'SHIPMENT_STATUS',
      title: 'Colis en transit',
      body: 'Votre colis est en route.',
      email: { to: 'n78@x.cd', subject: 'Suivi colis' },
      meta: { shipmentId: 'sh-x' },
    })
    const rows = await db.notification.findMany({ where: { clientId: c.id, type: 'SHIPMENT_STATUS' } })
    expect(rows).toHaveLength(2)
    const inApp = rows.find((r) => r.channel === 'IN_APP')
    const email = rows.find((r) => r.channel === 'EMAIL')
    expect(inApp?.deliveryStatus).toBe('SENT')
    expect(email?.deliveryStatus).toBe('PENDING')
    expect(JSON.parse(email!.meta!)).toEqual({ shipmentId: 'sh-x' })
  })

  it('notifySafe : DB en échec → erreur journalisée, jamais propagée', async () => {
    const spy = vi.spyOn(db.notification, 'create').mockRejectedValueOnce(new Error('DB down'))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(notifySafe({ type: 'T', title: 't', body: 'b' })).resolves.toBeUndefined()
    expect(spy).toHaveBeenCalledOnce()
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
    spy.mockRestore()
  })

  it('notifyStaffSafe : DB en échec → erreur journalisée, jamais propagée', async () => {
    const spy = vi.spyOn(db.user, 'findMany').mockRejectedValueOnce(new Error('DB down'))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(notifyStaffSafe({ type: 'T', title: 't', body: 'b' })).resolves.toBeUndefined()
    expect(spy).toHaveBeenCalledOnce()
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
    spy.mockRestore()
  })
})

// ---------- push ----------

describe('hpp-push — sendPushSafe fire-and-forget (Phase 7.8)', () => {
  beforeEach(async () => {
    await cleanupDb()
    webPushMock.sendNotification.mockClear()
    webPushMock.setVapidDetails.mockClear()
  })

  it('cible sans userId/clientId/roles → no-op silencieux', async () => {
    await expect(sendPushSafe({}, { title: 't', body: 'b' })).resolves.toEqual({ sent: 0, failed: 0, expired: 0 })
  })

  it('DB en échec → erreur avalée ({ sent:0 }) — jamais bloquant', async () => {
    process.env.HPP_VAPID_PUBLIC = 'pub-test-78'
    process.env.HPP_VAPID_PRIVATE = 'priv-test-78'
    const spy = vi.spyOn(db.pushSubscription, 'findMany').mockRejectedValueOnce(new Error('DB down'))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(sendPushSafe({ userId: 'u-78' }, { title: 't', body: 'b' })).resolves.toEqual({ sent: 0, failed: 0, expired: 0 })
    expect(spy).toHaveBeenCalledOnce()
    consoleSpy.mockRestore()
    spy.mockRestore()
    delete process.env.HPP_VAPID_PUBLIC
    delete process.env.HPP_VAPID_PRIVATE
  })

  it('credentials VAPID absents → no-op sans toucher la DB (mode dev/tests)', async () => {
    delete process.env.HPP_VAPID_PUBLIC
    delete process.env.HPP_VAPID_PRIVATE
    const spy = vi.spyOn(db.pushSubscription, 'findMany')
    await expect(sendPushSafe({ userId: 'u-78' }, { title: 't', body: 'b' })).resolves.toEqual({ sent: 0, failed: 0, expired: 0 })
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

// ---------- sse ----------

describe('hpp-sse — intervalMs par défaut (Phase 7.8)', () => {
  it('sans intervalMs → défaut 2000 ms ; maxDurationMs court → fermeture rapide', async () => {
    const poll = vi.fn(async () => null)
    const stream = sseStream({ signal: new AbortController().signal, poll, maxDurationMs: 30 })
    const reader = stream.getReader()
    const { value, done } = await reader.read()
    expect(done).toBe(false)
    expect(new TextDecoder().decode(value)).toBe('event: open\ndata: {"ok":true}\n\n')
    // boucle jusqu'à fermeture (heartbeats espacés de 2 s → maxDuration 30 ms coupe avant)
    const deadline = Date.now() + 4000
    let closed = false
    while (Date.now() < deadline) {
      const r = await reader.read()
      if (r.done) {
        closed = true
        break
      }
    }
    expect(closed).toBe(true)
    expect(poll).toHaveBeenCalled()
  }, 10000)
})
