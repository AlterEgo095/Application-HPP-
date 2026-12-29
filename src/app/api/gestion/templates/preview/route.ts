/**
 * Phase 8A — Preview template (§3 plan : « ne crée rien, ne fige rien »).
 * POST : génère un PDF d'exemple à partir de la configuration soumise (layout,
 * headerHtml, footerHtml, signatureId, logoUrl) — AUCUNE écriture en base.
 * HTML sanitizé côté serveur ; sceau de la signature revérifié.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { getCompanyData } from '@/lib/hpp-company-settings'
import {
  DOC_TYPES,
  parseTemplateLayout,
  sanitizeTemplateHtml,
  resolveSealedLogo,
  type DocType,
} from '@/lib/hpp-document-templates'
import { renderQuotePdf, renderInvoicePdf, type QuotePdfData } from '@/lib/hpp-pdf'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const body = (await req.json()) as Record<string, unknown>
    const docType = typeof body.docType === 'string' && (DOC_TYPES as readonly string[]).includes(body.docType)
      ? body.docType as DocType
      : 'INVOICE'

    const layout = parseTemplateLayout(typeof body.layout === 'string' ? body.layout : JSON.stringify(body.layout ?? {}))
    const headerHtml = body.headerHtml != null && String(body.headerHtml).trim() ? sanitizeTemplateHtml(String(body.headerHtml)) : null
    const footerHtml = body.footerHtml != null && String(body.footerHtml).trim() ? sanitizeTemplateHtml(String(body.footerHtml)) : null

    let signature: { imagePath: string; imageHash: string; label: string | null } | null = null
    if (body.signatureId && layout.signature) {
      const sig = await (await import('@/lib/db')).db.documentSignature.findFirst({
        where: { id: String(body.signatureId), isActive: true },
      })
      if (!sig) throw new HttpError(400, 'SIGNATURE_NOT_FOUND', 'Signature introuvable ou archivée')
      signature = { imagePath: sig.imagePath, imageHash: sig.imageHash, label: layout.signature.label }
    }
    let logoAbsPath: string | null = null
    if (body.logoUrl) {
      const clean = String(body.logoUrl).trim()
      logoAbsPath = clean ? resolveSealedLogo(clean) : null
      if (clean && !logoAbsPath) throw new HttpError(400, 'LOGO_INVALID', 'Logo introuvable')
    }

    const company = await getCompanyData()
    const sampleClient = {
      name: 'Client Exemple SARL',
      address: '12, Avenue du Commerce',
      city: 'Kinshasa',
      country: 'RDC',
      phone: '+243 810 000 000',
      email: 'client.exemple@example.cd',
      nif: 'NIF-EXEMPLE',
    }
    const lines = [
      { description: 'Fret aérien Shanghai → Kinshasa (ex. 45 kg)', quantity: 1, unitPrice: 1250, total: 1250 },
      { description: 'Dédouanement et livraison locale', quantity: 1, unitPrice: 350, total: 350 },
    ]
    const base: QuotePdfData = {
      number: docType === 'INVOICE' ? 'FAC-EXEMPLE-0001' : 'DEV-EXEMPLE-0001',
      status: docType === 'INVOICE' ? 'ISSUED' : 'DRAFT',
      currency: 'USD',
      exchangeRate: null,
      lines,
      subtotal: 1600,
      discountAmount: 0,
      taxAmount: 0,
      total: 1600,
      notesPublic: 'Document d\u2019exemple généré par l\u2019aperçu du template — aucune donnée réelle.',
      expiresAt: docType === 'INVOICE' ? null : new Date(Date.now() + 30 * 86400000),
      issuedOn: new Date(),
      client: sampleClient,
    }
    const ctx = {
      templateId: 'preview',
      templateName: 'Aperçu',
      templateVersion: 0,
      layout,
      headerHtml,
      footerHtml,
      signature,
      logoAbsPath,
    }
    const bytes = docType === 'INVOICE'
      ? await renderInvoicePdf({ ...base, issuedAt: new Date(), dueAt: new Date(Date.now() + 15 * 86400000) }, ctx)
      : await renderQuotePdf(base, ctx)
    return new NextResponse(bytes as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="apercu-template-${docType.toLowerCase()}.pdf"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
