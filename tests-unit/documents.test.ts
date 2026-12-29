/**
 * Phase 4 — tests hpp-document-service : magic bytes (bloque .exe déguisé),
 * tailles max (413), path traversal (400), sanitizeTitle, ClamAV stub,
 * archive soft, isolation portail (isInternal / archivedAt jamais exposés).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'fs'
import path from 'path'
import { db } from '@/lib/db'
import {
  DOC_TYPES,
  archiveDocument,
  detectMime,
  downloadFilename,
  readDocumentFile,
  resolveUnderRoot,
  sanitizeTitle,
  uploadDocument,
} from '@/lib/hpp-document-service'
import { HttpError } from '@/lib/hpp-errors'
import { uploadsRoot } from '@/lib/hpp-storage'
import { cleanupDb } from './cleanup'

let clientAId = ''
let clientBId = ''
let adminId = ''
const UPLOADED: string[] = []

function pdfBytes(): Uint8Array {
  const head = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]) // %PDF-1.7
  return head
}

function exeBytes(): Uint8Array {
  const head = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]) // MZ (Windows exe)
  return head
}

beforeAll(async () => {
  await cleanupDb()
  const ca = await db.client.create({ data: { name: 'DOC Client A', status: 'ACTIVE' } })
  const cb = await db.client.create({ data: { name: 'DOC Client B', status: 'ACTIVE' } })
  clientAId = ca.id
  clientBId = cb.id
  const u = await db.user.create({
    data: { email: `doc-admin-${Date.now()}@test.hpph.net`, passwordHash: 'x', name: 'Doc Admin', role: 'ADMIN' },
  })
  adminId = u.id
  mkdirSync(path.join(uploadsRoot(), clientAId), { recursive: true })
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('detectMime — signature réelle (magic bytes)', () => {
  it('PDF, JPEG, PNG, WEBP reconnus', () => {
    expect(detectMime(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe('application/pdf')
    expect(detectMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(detectMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png')
    const webp = new Uint8Array(12)
    webp.set([0x52, 0x49, 0x46, 0x46], 0)
    webp.set([0x57, 0x45, 0x42, 0x50], 8)
    expect(detectMime(webp)).toBe('image/webp')
  })

  it('.exe renommé .pdf → MZ détecté (jamais PDF)', () => {
    expect(detectMime(exeBytes())).toBe('application/x-msdownload')
  })

  it('ELF, ZIP détectés', () => {
    expect(detectMime(new Uint8Array([0x7f, 0x45, 0x4c, 0x46]))).toBe('application/x-elf')
    expect(detectMime(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe('application/zip')
  })

  it('octets aléatoires → octet-stream', () => {
    expect(detectMime(new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]))).toBe('application/octet-stream')
  })
})

describe('uploadDocument — validation et rangement', () => {
  it('PDF valide → créé : uuid, path uploads/<clientId>/<docType>/<uuid>.pdf', async () => {
    const doc = await uploadDocument({
      clientId: clientAId,
      docType: 'BILL_OF_LADING',
      data: pdfBytes(),
      originalName: 'mon super BL.pdf',
      uploadedById: adminId,
    })
    UPLOADED.push(doc.id)
    expect(doc.uuid).toMatch(/^[0-9a-f-]{36}$/)
    expect(doc.path).toBe(`${clientAId}/BILL_OF_LADING/${doc.uuid}.pdf`)
    expect(doc.mimeType).toBe('application/pdf')
    expect(doc.title).toBe('mon super BL.pdf')
    // le nom original N'EST PAS dans le path (interdit 8)
    expect(doc.path).not.toContain('mon super BL')
    expect(doc.sizeBytes).toBe(pdfBytes().byteLength)
  })

  it('.exe renommé .pdf → 400 INVALID_MIME (magic bytes, pas le Content-Type)', async () => {
    await expect(
      uploadDocument({ clientId: clientAId, docType: 'OTHER', data: exeBytes(), originalName: 'virus.pdf' }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_MIME' })
  })

  it('docType inconnu → 400 INVALID_DOC_TYPE', async () => {
    await expect(
      uploadDocument({ clientId: clientAId, docType: 'HACKER' as never, data: pdfBytes() }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_DOC_TYPE' })
  })

  it('fichier vide → 400 EMPTY_FILE', async () => {
    await expect(uploadDocument({ clientId: clientAId, docType: 'OTHER', data: new Uint8Array(0) })).rejects.toMatchObject({
      status: 400,
      code: 'EMPTY_FILE',
    })
  })

  it('PDF > 10 Mo → 413 FILE_TOO_LARGE ; image > 5 Mo → 413', async () => {
    const bigPdf = new Uint8Array(10 * 1024 * 1024 + 1)
    bigPdf.set([0x25, 0x50, 0x44, 0x46])
    await expect(uploadDocument({ clientId: clientAId, docType: 'OTHER', data: bigPdf })).rejects.toMatchObject({
      status: 413,
      code: 'FILE_TOO_LARGE',
    })

    const bigImg = new Uint8Array(5 * 1024 * 1024 + 1)
    bigImg.set([0xff, 0xd8, 0xff, 0xe0])
    await expect(uploadDocument({ clientId: clientAId, docType: 'OTHER', data: bigImg })).rejects.toMatchObject({
      status: 413,
      code: 'FILE_TOO_LARGE',
    })
  })

  it('tous les DOC_TYPES officiels acceptés par la liste', () => {
    expect(DOC_TYPES).toContain('BILL_OF_LADING')
    expect(DOC_TYPES).toContain('AWB')
    expect(DOC_TYPES).toContain('CUSTOMS')
    expect(DOC_TYPES).toContain('RECEIPT')
  })
})

describe('resolveUnderRoot — path traversal (défense en profondeur)', () => {
  it('../../etc/passwd → 400 PATH_TRAVERSAL', () => {
    expect(() => resolveUnderRoot(uploadsRoot(), '../../etc/passwd')).toThrow(HttpError)
    expect(() => resolveUnderRoot(uploadsRoot(), `${clientAId}/../../secret.txt`)).toThrow(HttpError)
  })

  it('chemin légitime résolu', () => {
    const abs = resolveUnderRoot(uploadsRoot(), `${clientAId}/OTHER/file.pdf`)
    expect(abs.startsWith(uploadsRoot())).toBe(true)
  })

  it('readDocumentFile refuse le traversal', () => {
    expect(() => readDocumentFile('../../etc/passwd')).toThrow(HttpError)
  })
})

describe('sanitizeTitle + downloadFilename', () => {
  it('retire les path et caractères de contrôle', () => {
    expect(sanitizeTitle('../../etc/passwd')).toBe('passwd') // base seule
    expect(sanitizeTitle('a\u0000b\x1fc.pdf')).toBe('abc.pdf') // contrôle supprimés ; ; conservé (légal en titre)
    expect(sanitizeTitle(undefined)).toBeNull()
  })

  it('downloadFilename : extension du fichier réel, base sanitizée', () => {
    const name = downloadFilename({ path: `${clientAId}/BILL_OF_LADING/x.pdf`, mimeType: 'application/pdf', title: 'Mon / BL "étrange".pdf', docType: 'BILL_OF_LADING', uuid: 'u1' })
    expect(name.endsWith('.pdf')).toBe(true)
    expect(name).not.toContain('/')
    expect(name).not.toContain('"')
  })
})

describe('Soft delete + isolation portail', () => {
  it('archiveDocument → archivedAt posé ; portail where (isInternal=false, archivedAt=null) → absent', async () => {
    const doc = await uploadDocument({ clientId: clientAId, docType: 'RECEIPT', data: pdfBytes(), uploadedById: adminId })
    UPLOADED.push(doc.id)
    await archiveDocument(doc.id, adminId)

    const stored = await db.document.findUnique({ where: { id: doc.id } })
    expect(stored!.archivedAt).not.toBeNull()

    const portalVisible = await db.document.findMany({
      where: { clientId: clientAId, isInternal: false, archivedAt: null },
    })
    expect(portalVisible.map((d) => d.id)).not.toContain(doc.id)
    // audit DELETE soft écrit
    const audit = await db.auditLog.findFirst({ where: { entity: 'Document', action: 'DELETE', entityId: doc.id } })
    expect(audit).not.toBeNull()
  })

  it('isInternal=true jamais visible portail', async () => {
    const internal = await uploadDocument({ clientId: clientAId, docType: 'OTHER', data: pdfBytes(), isInternal: true, uploadedById: adminId })
    UPLOADED.push(internal.id)
    const portalVisible = await db.document.findMany({
      where: { clientId: clientAId, isInternal: false, archivedAt: null },
    })
    expect(portalVisible.map((d) => d.id)).not.toContain(internal.id)
  })

  it('client B ne voit aucun document de A', async () => {
    const portalVisibleB = await db.document.findMany({
      where: { clientId: clientBId, isInternal: false, archivedAt: null },
    })
    expect(portalVisibleB).toHaveLength(0)
  })

  it('fichier réellement écrit sur disque et lisible par readDocumentFile', async () => {
    const doc = await uploadDocument({ clientId: clientAId, docType: 'CUSTOMS', data: pdfBytes(), uploadedById: adminId })
    UPLOADED.push(doc.id)
    const buf = readDocumentFile(doc.path)
    expect(buf.subarray(0, 4)).toEqual(Buffer.from(pdfBytes().subarray(0, 4)))
  })
})
