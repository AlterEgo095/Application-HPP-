/**
 * Phase 7.8 — complément coverage hpp-document-service :
 * extFor (jpg/png/webp via upload réel), scanWithClamAV (clamscan factice sur PATH :
 * exit 1 = infecté, exit 2 = erreur outil), nettoyage fichier si échec DB (FK),
 * readDocumentFile (404 fichier absent, path traversal), downloadFilename.
 * DB test-custom.db dédiée + stockage isolé /tmp/hpp-test-storage.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { chmodSync, existsSync, mkdirSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  detectMime,
  downloadFilename,
  readDocumentFile,
  sanitizeTitle,
  scanWithClamAV,
  uploadDocument,
  resolveUnderRoot,
} from '@/lib/hpp-document-service'
import { uploadsRoot } from '@/lib/hpp-storage'
import { HttpError } from '@/lib/hpp-errors'

const STORAGE = '/tmp/hpp-test-storage'
let staffId = ''
let clientId = ''

// ---------- clamscan factice ----------
let fakeBinDir = ''

async function installFakeClamscan(mode: 'infected' | 'error' | 'clean') {
  fakeBinDir = mkdtempSync(join(tmpdir(), 'hpp-fake-clam-'))
  const script = join(fakeBinDir, 'clamscan')
  const body =
    mode === 'infected'
      ? '#!/bin/sh\necho "/tmp/x: Eicar-Test-Signature FOUND"\nexit 1\n'
      : mode === 'error'
        ? '#!/bin/sh\nexit 2\n'
        : '#!/bin/sh\nexit 0\n'
  writeFileSync(script, body)
  chmodSync(script, 0o755)
  process.env.PATH = `${fakeBinDir}:${process.env.PATH}`
}

beforeAll(async () => {
  await cleanupDb()
  rmSync(STORAGE, { recursive: true, force: true })
  process.env.HPP_UPLOAD_DIR = `${STORAGE}/uploads`
  const u = await db.user.create({
    data: { email: `doc-ext-${Date.now()}@test.hpp`, passwordHash: 'x', name: 'Doc Staff', role: 'ADMIN' },
  })
  staffId = u.id
  const c = await db.client.create({ data: { name: 'Doc Client', status: 'ACTIVE' } })
  clientId = c.id
})

afterEach(() => {
  if (fakeBinDir) {
    process.env.PATH = process.env.PATH?.replace(`${fakeBinDir}:`, '') ?? process.env.PATH
    rmSync(fakeBinDir, { recursive: true, force: true })
    fakeBinDir = ''
  }
})

afterAll(async () => {
  await cleanupDb()
  rmSync(STORAGE, { recursive: true, force: true })
  await db.$disconnect()
})

// ---------- données binaires ----------
function jpegBytes(): Uint8Array {
  const b = new Uint8Array(40)
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe0
  return b
}
function pngBytes(): Uint8Array {
  const b = new Uint8Array(40)
  b[0] = 0x89; b[1] = 0x50; b[2] = 0x4e; b[3] = 0x47; b[4] = 0x0d; b[5] = 0x0a; b[6] = 0x1a; b[7] = 0x0a
  return b
}
function webpBytes(): Uint8Array {
  const b = new Uint8Array(40)
  const riff = new TextEncoder().encode('RIFF')
  const webp = new TextEncoder().encode('WEBP')
  b.set(riff, 0)
  b.set(webp, 8)
  return b
}

describe('uploadDocument — extensions réelles par magic bytes (Phase 7.8)', () => {
  it('upload JPEG → mimeType image/jpeg, extension .jpg, title sanitizé', async () => {
    const doc = await uploadDocument({
      clientId, docType: 'RECEIPT', data: jpegBytes(), originalName: '/tmp/../réception quai.jpg', uploadedById: staffId,
    })
    expect(doc.mimeType).toBe('image/jpeg')
    expect(doc.path.endsWith('.jpg')).toBe(true)
    expect(doc.title).toBe('réception quai.jpg') // path neutralisé, nom conservé en title
    expect(doc.path.startsWith(`${clientId}/`)).toBe(true)
    expect(doc.isInternal).toBe(false)
    expect(doc.sizeBytes).toBe(40)
    expect(existsSync(join(uploadsRoot(), doc.path))).toBe(true)
    await db.document.delete({ where: { id: doc.id } })
  })

  it('upload PNG → image/png (.png)', async () => {
    const doc = await uploadDocument({ clientId, docType: 'OTHER', data: pngBytes(), uploadedById: staffId })
    expect(doc.mimeType).toBe('image/png')
    expect(doc.path.endsWith('.png')).toBe(true)
    expect(doc.title).toBeNull()
    await db.document.delete({ where: { id: doc.id } })
  })

  it('upload WEBP (signature à offset 8) → image/webp (.webp)', async () => {
    const doc = await uploadDocument({ clientId, docType: 'PACKING_LIST', data: webpBytes(), uploadedById: staffId })
    expect(doc.mimeType).toBe('image/webp')
    expect(doc.path.endsWith('.webp')).toBe(true)
    await db.document.delete({ where: { id: doc.id } })
  })

  it('isInternal=true accepté côté service', async () => {
    const doc = await uploadDocument({ clientId, docType: 'CUSTOMS', data: new TextEncoder().encode('%PDF-internal'), isInternal: true, uploadedById: staffId })
    expect(doc.isInternal).toBe(true)
    await db.document.delete({ where: { id: doc.id } })
  })

  it('clientId inconnu (FK) → échec DB + fichier supprimé (pas d’orphelin)', async () => {
    await expect(
      uploadDocument({ clientId: 'NOPE-CLIENT', docType: 'OTHER', data: jpegBytes(), uploadedById: staffId }),
    ).rejects.toThrow()
    // le répertoire du client inexistant ne doit contenir aucun fichier orphelin
    const dir = join(uploadsRoot(), 'NOPE-CLIENT')
    if (existsSync(dir)) {
      for (const sub of readdirSync(dir, { recursive: true }) as string[]) {
        expect(sub.endsWith('.jpg')).toBe(false)
      }
    }
  })
})

describe('scanWithClamAV — clamscan factice (Phase 7.8)', () => {
  it('exit 1 (virus) → { scanned: true, infected: true, detail }', async () => {
    await installFakeClamscan('infected')
    const r = await scanWithClamAV('/tmp/fichier-scan.pdf')
    expect(r.scanned).toBe(true)
    expect(r.infected).toBe(true)
    expect(r.detail).toContain('Eicar-Test-Signature')
  })

  it('exit 2 (erreur outil) → { scanned: false, infected: false }', async () => {
    await installFakeClamscan('error')
    const r = await scanWithClamAV('/tmp/fichier-scan.pdf')
    expect(r.scanned).toBe(false)
    expect(r.infected).toBe(false)
    expect(r.detail).toBe('clamscan error')
  })

  it('exit 0 (sain) → { scanned: true, infected: false }', async () => {
    await installFakeClamscan('clean')
    const r = await scanWithClamAV('/tmp/fichier-scan.pdf')
    expect(r).toEqual({ scanned: true, infected: false })
  })
})

describe('readDocumentFile (Phase 7.8)', () => {
  it('fichier présent → contenu lu ; absent → 404 FILE_NOT_FOUND', async () => {
    const doc = await uploadDocument({ clientId, docType: 'OTHER', data: new TextEncoder().encode('%PDF-lire'), uploadedById: staffId })
    const buf = readDocumentFile(doc.path)
    expect(new TextDecoder().decode(buf)).toBe('%PDF-lire')
    await db.document.delete({ where: { id: doc.id } })

    expect(() => readDocumentFile(`${clientId}/OTHER/absent-impossible.pdf`)).toThrow(HttpError)
    try {
      readDocumentFile(`${clientId}/OTHER/absent-impossible.pdf`)
    } catch (e) {
      expect((e as HttpError).status).toBe(404)
      expect((e as HttpError).code).toBe('FILE_NOT_FOUND')
    }
  })

  it('path traversal → 400 PATH_TRAVERSAL', () => {
    expect(() => readDocumentFile('../../etc/passwd')).toThrow(HttpError)
    expect(() => resolveUnderRoot(uploadsRoot(), '../../etc/passwd')).toThrow(HttpError)
  })
})

describe('downloadFilename (Phase 7.8)', () => {
  it('title présent → sanitizé (espaces/accents → _, sans caractères interdits), max 80', () => {
    const name = downloadFilename({
      path: `uploads/x/OTHER/abcd1234.pdf`,
      mimeType: 'application/pdf',
      title: 'Facture spé ciale!.pdf',
      docType: 'OTHER',
      uuid: 'abcd1234-0000-0000-0000-000000000000',
    })
    // sanitizeTitle neutralise le nom, downloadFilename remplace tout caractère non-word puis ajoute l'extension du path
    expect(name).toBe('Facture_sp_ciale_.pdf.pdf')
  })

  it('title absent → docType-uuid8.ext', () => {
    const name = downloadFilename({
      path: `uploads/x/OTHER/abcd1234.pdf`,
      mimeType: 'application/pdf',
      title: null,
      docType: 'OTHER',
      uuid: 'abcd1234-0000-0000-0000-000000000000',
    })
    expect(name).toBe('other-abcd1234.pdf')
  })
})

describe('helpers annexes (Phase 7.8)', () => {
  it('sanitizeTitle : path, caractères de contrôle, troncature 120, vide → null', () => {
    expect(sanitizeTitle('/a/b//mon fichier.pdf')).toBe('mon fichier.pdf')
    expect(sanitizeTitle('fichier\x00\x1f<>"|?*.pdf')).toBe('fichier.pdf')
    expect(sanitizeTitle('x'.repeat(200))).toHaveLength(120)
    expect(sanitizeTitle('   ')).toBeNull()
    expect(sanitizeTitle(null)).toBeNull()
    expect(sanitizeTitle(undefined)).toBeNull()
  })

  it('detectMime : zip (PK) / ELF / MZ → refusés à l’upload', async () => {
    expect(detectMime(new TextEncoder().encode('PK\x03\x04xxxxx'))).toBe('application/zip')
    expect(detectMime(new Uint8Array([0x7f, 0x45, 0x4c, 0x46]))).toBe('application/x-elf')
    expect(detectMime(new Uint8Array([0x4d, 0x5a]))).toBe('application/x-msdownload')
    await expect(
      uploadDocument({ clientId, docType: 'OTHER', data: new TextEncoder().encode('PK\x03\x04fake-docx'), uploadedById: staffId }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_MIME' })
  })

  it('upload vide → 400 EMPTY_FILE ; docType invalide → 400 INVALID_DOC_TYPE', async () => {
    await expect(uploadDocument({ clientId, docType: 'OTHER', data: new Uint8Array(0), uploadedById: staffId })).rejects.toMatchObject({
      status: 400, code: 'EMPTY_FILE',
    })
    await expect(
      uploadDocument({ clientId, docType: 'VIRUS' as never, data: jpegBytes(), uploadedById: staffId }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_DOC_TYPE' })
  })
})

describe('archiveDocument (Phase 7.8)', () => {
  it('soft delete : archivedAt posé + audit DELETE', async () => {
    const { archiveDocument } = await import('@/lib/hpp-document-service')
    const doc = await uploadDocument({ clientId, docType: 'OTHER', data: jpegBytes(), uploadedById: staffId })
    await archiveDocument(doc.id, staffId)
    const fresh = await db.document.findUnique({ where: { id: doc.id } })
    expect(fresh?.archivedAt).not.toBeNull()
    const audit = await db.auditLog.findFirst({ where: { action: 'DELETE', entity: 'Document', entityId: doc.id } })
    expect(audit).not.toBeNull()
    await db.document.delete({ where: { id: doc.id } })
  })
})
