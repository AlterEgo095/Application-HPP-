/** Import CSV clients (Phase 2 §3.1 bonus) — transactionnel tout-ou-rien, audit CLIENT_IMPORT. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { parseImportCsv } from '@/lib/hpp-csv'

export const dynamic = 'force-dynamic'

const schema = z.object({
  csv: z.string().min(5).max(500_000),
  confirm: z.boolean().default(false),
})

/** POST avec confirm=false → preview des 5 premières lignes + détection doublons. */
export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Fichier CSV invalide' }, { status: 400 })
  const { csv, confirm } = parsed.data

  const { rows, errors } = parseImportCsv(csv)
  if (rows.length === 0 && errors.length > 0) {
    return NextResponse.json({ error: 'Aucune ligne valide', errors: errors.slice(0, 10) }, { status: 400 })
  }

  // Détection doublons email (existants + doublons internes au fichier).
  const emails = rows.map((r) => r.email).filter(Boolean)
  const existing = new Set<string>()
  if (emails.length > 0) {
    const hits = await db.client.findMany({
      where: { email: { in: emails.map((e) => e.toLowerCase()) } },
      select: { email: true },
    })
    hits.forEach((h) => {
      if (h.email) existing.add(h.email.toLowerCase())
    })
  }
  const seenInFile = new Set<string>()
  const duplicateLines: number[] = []
  let validRows: { nom: string; email: string; phone: string }[] = []
  const warnings: string[] = []

  rows.forEach((r, idx) => {
    if (r.email) {
      if (existing.has(r.email) || seenInFile.has(r.email)) {
        duplicateLines.push(idx + 2) // +2 : header + 1-based
        warnings.push(`Ligne ${idx + 2} : email ${r.email} déjà présent — ligne ignorée`)
        return
      }
      seenInFile.add(r.email)
    }
    validRows.push(r)
  })

  if (!confirm) {
    return NextResponse.json({
      preview: validRows.slice(0, 5),
      totalValid: validRows.length,
      totalSkipped: duplicateLines.length,
      warnings: warnings.slice(0, 10),
      parseErrors: errors.slice(0, 10),
    })
  }

  // Import transactionnel tout-ou-rien.
  if (validRows.length === 0) {
    return NextResponse.json({ error: 'Aucune ligne importable' }, { status: 400 })
  }
  try {
    const created = await db.$transaction(async (tx) => {
      const out: string[] = []
      for (const r of validRows) {
        const c = await tx.client.create({
          data: {
            name: r.nom,
            email: r.email || null,
            phone: r.phone || null,
            status: 'ACTIVE',
            source: 'STAFF',
          },
        })
        out.push(c.id)
      }
      return out
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_IMPORT',
      entity: 'Client', entityId: undefined, ip: g.ip, meta: { rowCount: created.length, skipped: duplicateLines.length, errors: errors.length },
    })
    return NextResponse.json({ ok: true, imported: created.length, skipped: duplicateLines.length })
  } catch {
    return NextResponse.json({ error: 'Import échoué — transaction annulée, aucune ligne créée' }, { status: 500 })
  }
}
