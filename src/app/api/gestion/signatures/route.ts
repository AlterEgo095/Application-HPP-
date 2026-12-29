/**
 * Phase 8A — Signatures scellées.
 * GET  : liste (staff) — sceaux sha256 exposés pour badge UI.
 * POST : upload multipart (ADMIN) — PNG fond transparent ≥800 px ≤1 Mo, figé 0444,
 *        sceau sha256 à l'upload. JAMAIS de hard delete ensuite (archivage uniquement).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { saveSignatureUpload } from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const items = await db.documentSignature.findMany({
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true, name: true, role: true, imagePath: true, imageHash: true,
        sizeBytes: true, widthPx: true, heightPx: true, isActive: true, createdAt: true,
      },
    })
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
    if (!(file instanceof File)) throw new HttpError(400, 'FILE_REQUIRED', 'Fichier signature requis (champ « file »)')
    const name = String(form.get('name') ?? '').trim()
    const role = String(form.get('role') ?? 'DIRECTRICE')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const sig = await saveSignatureUpload(bytes, { name, role }, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ signature: sig }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
