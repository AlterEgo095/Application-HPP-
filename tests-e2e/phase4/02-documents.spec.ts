/**
 * Phase 4 — documents / upload sécurisé (scénarios 5-10).
 * P4-5  upload PDF valide → visible + téléchargeable (200)
 * P4-6  .exe renommé .pdf → 400 INVALID_MIME (magic bytes)
 * P4-7  EICAR → 400 (ClamAV absent en dev → filtre magic bytes ; FILE_INFECTED si clamscan)
 * P4-8  nom ../../etc/passwd → stockage UUID seul (path traversal impossible)
 * P4-9  isolation portail A↔B sur documents d'expédition → 403
 * P4-10 document isInternal (équivalent isPublic:false) → 403 portail
 */
import { test, expect } from '@playwright/test'
import { p7Session, p7CloseSessions, p7CreateClient, p7CreateShipment, P7Cleaner } from '../p7/helpers'

const cleaner = new P7Cleaner()

const MIN_PDF = Buffer.concat([
  Buffer.from('%PDF-1.4\n'),
  Buffer.from('1 0 obj<</Type/Catalog>>endobj\ntrailer<<>>\n%%EOF\n'),
])
const EXE_BYTES = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 0x90)])
const EICAR = Buffer.from(String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`)

async function upload(request: Awaited<ReturnType<typeof p7Session>>['request'], fields: Record<string, string>, file: { name: string; mimeType: string; buffer: Buffer }) {
  return request.post('/api/gestion/documents', { multipart: { ...fields, file } })
}

test.describe.serial('Phase 4 — documents', () => {
  let staff: Awaited<ReturnType<typeof p7Session>>
  let clientA: Awaited<ReturnType<typeof p7Session>>
  let clientB: Awaited<ReturnType<typeof p7Session>>
  let clientAId = ''
  let crmClientId = ''
  let shipmentId = ''
  let shipmentNumber = ''

  test.beforeAll(async ({ browser }) => {
    staff = await p7Session(browser, 'staff')
    clientA = await p7Session(browser, 'clientA')
    clientB = await p7Session(browser, 'clientB')
    clientAId = clientA.clientId!
    const created = await p7CreateClient(staff.request, 'P7TEST Documents')
    crmClientId = created.id
    cleaner.addClient(crmClientId)
    // expédition de A (client démo) pour les tests d'isolation portail
    const sh = await p7CreateShipment(staff.request, clientAId)
    cleaner.addShipment(sh.id)
    shipmentId = sh.id
    shipmentNumber = sh.number
  })

  test('P4-5 — upload PDF valide → visible + téléchargeable (200)', async () => {
    // expédition propre au client CRM de test (rattachement cohérent)
    const sh = await p7CreateShipment(staff.request, crmClientId)
    cleaner.addShipment(sh.id)

    const res = await upload(staff.request, { clientId: crmClientId, docType: 'BILL_OF_LADING', shipmentId: sh.id }, { name: 'P7TEST-bl.pdf', mimeType: 'application/pdf', buffer: MIN_PDF })
    expect(res.status()).toBe(201)
    const { document: doc } = (await res.json()) as { document: { id: string; path: string; mimeType: string; uuid: string } }
    cleaner.addDocument(doc.id)
    expect(doc.mimeType).toBe('application/pdf')
    // path structuré <clientId>/<docType>/<uuid>.pdf (relatif sous uploadsRoot) — aucun composant de nom d'origine
    expect(doc.path).toMatch(/^[\w-]+\/BILL_OF_LADING\/[\w-]+\.pdf$/)

    // visible dans la liste staff filtrée par expédition
    const list = await staff.request.get(`/api/gestion/documents?shipmentId=${sh.id}&clientId=${crmClientId}`)
    expect(list.status()).toBe(200)
    const listBody = (await list.json()) as { items: { id: string }[]; total?: number }
    if (process.env.P7_DEBUG) console.log('[P4-5 debug] doc=', doc.id, 'list=', JSON.stringify(listBody).slice(0, 400))
    const { items } = listBody
    expect(items.some((d) => d.id === doc.id)).toBe(true)

    // téléchargeable : 200 + bytes PDF + audit DOC_DOWNLOAD
    const dl = await staff.request.get(`/api/gestion/documents/${doc.id}/download`)
    expect(dl.status()).toBe(200)
    expect(dl.headers()['content-type']).toBe('application/pdf')
    expect((await dl.body()).subarray(0, 5).toString()).toBe('%PDF-')
  })

  test('P4-6 — upload .exe renommé .pdf → 400 INVALID_MIME', async () => {
    const res = await upload(staff.request, { clientId: crmClientId, docType: 'OTHER' }, { name: 'P7TEST-faux.pdf', mimeType: 'application/pdf', buffer: EXE_BYTES })
    expect(res.status()).toBe(400)
    const body = (await res.json()) as { error: string; message?: string }
    expect(body.error).toBe('INVALID_MIME')
    expect(body.message).toContain('x-msdownload')
  })

  test('P4-7 — upload EICAR → 400 (antivirus ou magic bytes)', async () => {
    const res = await upload(staff.request, { clientId: crmClientId, docType: 'OTHER' }, { name: 'P7TEST-eicar.pdf', mimeType: 'application/pdf', buffer: EICAR })
    expect(res.status()).toBe(400)
    const body = (await res.json()) as { error: string }
    // clamscan absent en dev → rejet par signature (octet-stream) ; avec ClamAV → FILE_INFECTED
    expect(['INVALID_MIME', 'FILE_INFECTED']).toContain(body.error)
  })

  test('P4-8 — nom ../../etc/passwd → stockage UUID seul, title sanitizé', async () => {
    const res = await upload(staff.request, { clientId: crmClientId, docType: 'CUSTOMS' }, { name: '../../etc/passwd', mimeType: 'application/pdf', buffer: MIN_PDF })
    expect(res.status()).toBe(201)
    const { document: doc } = (await res.json()) as { document: { id: string; path: string; title: string | null; uuid: string } }
    cleaner.addDocument(doc.id)

    // path structuré uploads/<clientId>/<docType>/<uuid>.<ext> — aucun composant de nom d'origine
    expect(doc.path).not.toContain('..')
    expect(doc.path).not.toContain('etc')
    expect(doc.path).not.toContain('passwd')
    expect(doc.path.split('/').pop()).toMatch(/^[\w-]+\.pdf$/) // uuid seul
    expect(doc.uuid).toMatch(/^[\w-]+$/)

    // title d'affichage : basename sans séparateurs
    expect(doc.title).not.toContain('/')
    expect(doc.title).not.toContain('\\')
    expect(doc.title?.toLowerCase()).not.toContain('etc')

    // le fichier est bien lisible sous la racine uploads (résolution stricte)
    const dl = await staff.request.get(`/api/gestion/documents/${doc.id}/download`)
    expect(dl.status()).toBe(200)
  })

  test('P4-9 — isolation portail A↔B sur documents expédition → 403', async () => {
    // doc rattaché à l'expédition de A
    const res = await upload(staff.request, { clientId: clientAId, docType: 'CUSTOMS', shipmentId }, { name: 'P7TEST-douane-A.pdf', mimeType: 'application/pdf', buffer: MIN_PDF })
    expect(res.status()).toBe(201)
    const { document: doc } = (await res.json()) as { document: { id: string } }
    cleaner.addDocument(doc.id)

    // A (propriétaire) : expédition + document accessibles
    const ownShip = await clientA.request.get(`/api/portail/shipments/${shipmentId}`)
    expect(ownShip.status()).toBe(200)
    const ownDoc = await clientA.request.get(`/api/portail/documents/${doc.id}/download`)
    expect(ownDoc.status()).toBe(200)

    // B : expédition de A → 403 (+ audit SCOPE_VIOLATION)
    const bShip = await clientB.request.get(`/api/portail/shipments/${shipmentId}`)
    expect(bShip.status()).toBe(403)

    // B : document de A → 403
    const bDoc = await clientB.request.get(`/api/portail/documents/${doc.id}/download`)
    expect(bDoc.status()).toBe(403)

    // la liste de B ne fuit ni le shipment ni le doc de A
    const bListShip = await (await clientB.request.get('/api/portail/shipments')).text()
    expect(bListShip.includes(shipmentNumber)).toBe(false)
  })

  test('P4-10 — document isInternal (≈ isPublic:false) → 403 portail', async () => {
    // Équivalent le plus proche de « isPublic:false » dans ce codebase : isInternal=true
    // (le portail n'expose que isInternal=false — verrou §2.4 documents route portail).
    const res = await upload(staff.request, { clientId: clientAId, docType: 'CUSTOMS', shipmentId, isInternal: 'true' }, { name: 'P7TEST-internal-A.pdf', mimeType: 'application/pdf', buffer: MIN_PDF })
    expect(res.status()).toBe(201)
    const { document: doc } = (await res.json()) as { document: { id: string; isInternal: boolean } }
    cleaner.addDocument(doc.id)
    expect(doc.isInternal).toBe(true)

    // même le propriétaire ne peut PAS le télécharger via le portail
    const own = await clientA.request.get(`/api/portail/documents/${doc.id}/download`)
    expect(own.status()).toBe(403)

    // mais le staff reste autorisé (usage interne)
    const staffDl = await staff.request.get(`/api/gestion/documents/${doc.id}/download`)
    expect(staffDl.status()).toBe(200)

    // et il n'apparaît pas dans le détail portail de l'expédition
    const detail = await clientA.request.get(`/api/portail/shipments/${shipmentId}`)
    const { shipment } = (await detail.json()) as { shipment: { documents: { id: string }[] } }
    expect(shipment.documents.some((d) => d.id === doc.id)).toBe(false)
  })

  test.afterAll(async () => {
    await cleaner.flush()
    await p7CloseSessions()
  })
})
