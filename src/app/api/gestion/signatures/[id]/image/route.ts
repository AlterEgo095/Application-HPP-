/**
 * Phase 8A — Image d'une signature (staff) — lecture après VÉRIFICATION du sceau
 * sha256 (409 SIGNATURE_SEAL_BROKEN si le fichier a été altéré).
 */
import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { signatureAbsPath } from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const sig = await db.documentSignature.findUnique({ where: { id } })
    if (!sig) throw new HttpError(404, 'NOT_FOUND', 'Signature introuvable')
    const abs = signatureAbsPath(sig.imagePath)
    let bytes: Buffer
    try {
      bytes = readFileSync(abs)
    } catch {
      throw new HttpError(404, 'FILE_MISSING', 'Fichier signature introuvable sur le stockage')
    }
    const actual = createHash('sha256').update(bytes).digest('hex')
    if (actual !== sig.imageHash) {
      throw new HttpError(409, 'SIGNATURE_SEAL_BROKEN', 'Sceau sha256 invalide — la signature a potentiellement été altérée')
    }
    return new NextResponse(bytes as unknown as BodyInit, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, max-age=60',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
