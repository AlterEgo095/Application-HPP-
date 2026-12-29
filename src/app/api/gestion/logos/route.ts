/**
 * Phase 8A — Logos scellés (uploads/logos/).
 * GET  : liste des logos disponibles (staff).
 * POST : upload multipart (ADMIN) — PNG/JPG ≤1 Mo, magic bytes, figé 0444 + sha256
 *        dans l'audit. Le chemin `logos/<uuid>.<ext>` est utilisable comme
 *        template.logoUrl (résolution stricte anti-traversal côté service).
 */
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { createHash } from 'crypto'
import { mkdirSync, writeFileSync, chmodSync, readdirSync, statSync } from 'fs'
import path from 'path'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { uploadsRoot } from '@/lib/hpp-storage'

export const dynamic = 'force-dynamic'

const LOGO_MAX_BYTES = 1024 * 1024

function logosDir(): string {
  const dir = path.join(uploadsRoot(), 'logos')
  mkdirSync(dir, { recursive: true })
  return dir
}

function detectImageMime(b: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  return null
}

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const dir = path.join(uploadsRoot(), 'logos')
    const entries = statSync(dir, { throwIfNoEntry: false }) ? readdirSync(dir) : []
    const items = entries
      .filter((f) => /^[a-zA-Z0-9._-]+$/.test(f))
      .map((f) => ({ logoUrl: `logos/${f}`, name: f }))
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) throw new HttpError(400, 'FILE_REQUIRED', 'Fichier logo requis (champ « file »)')
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (bytes.byteLength === 0) throw new HttpError(400, 'FILE_EMPTY', 'Fichier vide')
    if (bytes.byteLength > LOGO_MAX_BYTES) throw new HttpError(413, 'FILE_TOO_LARGE', 'Logo : max 1 Mo')
    const mime = detectImageMime(bytes)
    if (!mime) throw new HttpError(400, 'INVALID_IMAGE', 'Logo : PNG ou JPG requis (magic bytes)')
    const ext = mime === 'image/png' ? 'png' : 'jpg'
    const rel = `logos/${randomUUID()}.${ext}`
    const abs = path.join(logosDir(), path.basename(rel))
    writeFileSync(abs, bytes)
    try { chmodSync(abs, 0o444) } catch { /* FS peut refuser — sceau applicatif maintenu */ }
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'LOGO_UPLOADED', entity: 'DocumentTemplate',
      meta: { logoUrl: rel, sha256, sizeBytes: bytes.byteLength },
    })
    return NextResponse.json({ logoUrl: rel, sha256, sizeBytes: bytes.byteLength }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
