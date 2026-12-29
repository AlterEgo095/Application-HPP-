/**
 * Génération PDF commerciale — @react-pdf/renderer, SERVER-ONLY (§3.16 + D-E5).
 * - Devis : rendu à la volée en DRAFT, FIGÉ à SENT (writeFrozenPdf par le service)
 * - Facture : FIGÉ à l'émission ISSUED (numéro légal inclus, chemin sans UUID)
 * - Facture VOID : PDF séparé avec bandeau « ANNULÉE » + raison (D-P3-4)
 * ⚠️ Jamais importé côté client (bundle) — uniquement dans les API routes runtime nodejs.
 */
import React from 'react'
import { Document, Page, Text, View, StyleSheet, Image, pdf } from '@react-pdf/renderer'
import path from 'path'
import { statSync } from 'fs'
import { HPP_COMPANY } from './hpp-company'
import { getCompanyData, type CompanyData } from './hpp-company-settings'
import { formatAmount } from './hpp-currency'
import {
  resolveDocumentContext,
  htmlToPdfLines,
  buildTemplateVariables,
  verifySignatureSeal,
  signatureAbsPath,
  type DocumentContext,
} from './hpp-document-templates'
import { readFileSync } from 'fs'

const ACCENT_HISTORIQUE = '#0B5FFF'

/** Dimensions PNG (IHDR) — les signatures sont garanties PNG à l'upload (magic bytes). */
function signatureImageSize(absPath: string): { width: number; height: number } | null {
  try {
    const buf = readFileSync(absPath)
    if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    return width > 0 && height > 0 ? { width, height } : null
  } catch {
    return null
  }
}

const styles = StyleSheet.create({
  page: { paddingTop: 32, paddingBottom: 40, paddingHorizontal: 36, fontSize: 9.5, color: '#1a1a1a', fontFamily: 'Helvetica' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 },
  brand: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  logo: { width: 42, height: 42, objectFit: 'contain' },
  brandName: { fontSize: 14, fontWeight: 700, color: '#0B5FFF' },
  brandSub: { fontSize: 8, color: '#555' },
  docTitle: { fontSize: 18, fontWeight: 700, textAlign: 'right' },
  docRef: { fontSize: 11, textAlign: 'right', color: '#0B5FFF', fontWeight: 700, marginTop: 2 },
  metaBox: { textAlign: 'right', fontSize: 8.5, color: '#444', marginTop: 4 },
  parties: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  party: { flex: 1, borderWidth: 0.8, borderColor: '#d4d4d4', borderRadius: 4, padding: 8 },
  partyTitle: { fontSize: 8, color: '#888', marginBottom: 4, textTransform: 'uppercase' },
  partyName: { fontSize: 10.5, fontWeight: 700 },
  partyLine: { fontSize: 8.5, color: '#333', marginTop: 1 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#0B5FFF', color: '#fff', padding: 6, borderRadius: 3 },
  row: { flexDirection: 'row', borderBottomWidth: 0.6, borderBottomColor: '#e5e5e5', paddingVertical: 5 },
  colDesc: { flex: 5, paddingLeft: 2 },
  colQty: { flex: 1.4, textAlign: 'right' },
  colUnit: { flex: 2, textAlign: 'right' },
  colTotal: { flex: 2.2, textAlign: 'right', paddingRight: 2 },
  totals: { marginTop: 12, alignSelf: 'flex-end', width: '52%' },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2.5 },
  totalLabel: { color: '#555' },
  totalValue: { fontWeight: 700 },
  grandTotal: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#0B5FFF', color: '#fff', padding: 7, borderRadius: 3, marginTop: 4, fontSize: 11.5, fontWeight: 700 },
  notes: { marginTop: 14, fontSize: 8.5, color: '#333' },
  notesTitle: { fontSize: 8, color: '#888', textTransform: 'uppercase', marginBottom: 2 },
  footer: { position: 'absolute', bottom: 28, left: 36, right: 36, fontSize: 7.5, color: '#777', borderTopWidth: 0.6, borderTopColor: '#e5e5e5', paddingTop: 6 },
  legalMention: { marginTop: 14, fontSize: 7.5, color: '#666', fontStyle: 'italic' },
  voidBanner: { backgroundColor: '#dc2626', color: '#fff', textAlign: 'center', fontSize: 20, fontWeight: 700, padding: 14, borderRadius: 6, marginBottom: 16 },
  voidReason: { borderWidth: 1, borderColor: '#dc2626', color: '#7f1d1d', padding: 8, borderRadius: 4, fontSize: 9.5, marginBottom: 16 },
  logoFallback: { width: 42, height: 42, borderRadius: 8, backgroundColor: '#0B5FFF', color: '#fff', textAlign: 'center', lineHeight: 42, fontSize: 16, fontWeight: 700 },
  // Phase 8A — bandeau en-tête / lignes de pied additionnels / bloc signature
  tplHeader: { marginBottom: 12, paddingTop: 8, borderTopWidth: 1.2, borderTopColor: '#0B5FFF' },
  tplHeaderLine: { fontSize: 8.5, color: '#333', marginTop: 1.5 },
  tplFooterLine: { fontSize: 7.5, color: '#555', marginTop: 1 },
  signatureBlock: { marginTop: 22, alignSelf: 'flex-end', maxWidth: 220, alignItems: 'center' },
  signatureLabel: { fontSize: 8.5, color: '#333', marginTop: 4, textAlign: 'center' },
})

function BrandBlock({ company, logoAbsPath, accent }: { company: PdfCompany; logoAbsPath?: string | null; accent?: string }) {
  const logoAbs = logoAbsPath ?? path.join(process.cwd(), 'public', 'hpp-logo.jpg')
  const hasLogo = statSync(logoAbs, { throwIfNoEntry: false })
  return (
    <View style={styles.brand}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- composant Image react-pdf (pas de prop alt) */}
      {hasLogo ? <Image style={styles.logo} src={logoAbs} /> : <Text style={[styles.logoFallback, accent ? { backgroundColor: accent } : undefined]}>H</Text>}
      <View>
        <Text style={[styles.brandName, accent ? { color: accent } : undefined]}>{company.name}</Text>
        <Text style={styles.brandSub}>{company.address}</Text>
        <Text style={styles.brandSub}>{company.phone} · {company.website}</Text>
      </View>
    </View>
  )
}

/** Bandeau d'en-tête additionnel (template 8A) — HTML sanitizé → lignes stylées avec variables. */
function TemplateHeaderBanner({ ctx, vars, accent }: { ctx: DocumentContext; vars: Record<string, string>; accent?: string }) {
  if (!ctx.headerHtml) return null
  const lines = htmlToPdfLines(ctx.headerHtml, vars)
  if (lines.length === 0) return null
  return (
    <View style={[styles.tplHeader, accent ? { borderTopColor: accent } : undefined]} wrap={false}>
      {lines.map((l, li) => (
        <Text key={li} style={[styles.tplHeaderLine, l.bold ? { fontWeight: 700 } : undefined]}>
          {l.segments.map((s, si) => (
            <Text key={si} style={[s.bold ? { fontWeight: 700 } : undefined, s.italic ? { fontStyle: 'italic' } : undefined, s.underline ? { textDecoration: 'underline' } : undefined]}>{s.text}</Text>
          ))}
        </Text>
      ))}
    </View>
  )
}

/** Lignes de pied additionnelles (template 8A) — rendues au-dessus du pied légal standard. */
function TemplateFooterLines({ ctx, vars }: { ctx: DocumentContext; vars: Record<string, string> }) {
  if (!ctx.footerHtml) return null
  const lines = htmlToPdfLines(ctx.footerHtml, vars)
  if (lines.length === 0) return null
  return (
    <>
      {lines.map((l, li) => (
        <Text key={li} style={[styles.tplFooterLine, l.bold ? { fontWeight: 700 } : undefined]}>
          {l.segments.map((s, si) => (
            <Text key={si} style={[s.bold ? { fontWeight: 700 } : undefined, s.italic ? { fontStyle: 'italic' } : undefined, s.underline ? { textDecoration: 'underline' } : undefined]}>{s.text}</Text>
          ))}
        </Text>
      ))}
    </>
  )
}

/** Bloc signature scellée (template 8A) — image PNG + libellé. Le sceau est vérifié avant rendu. */
function SignatureBlock({ ctx }: { ctx: DocumentContext }) {
  if (!ctx.signature) return null
  const sig = ctx.signature
  const size = signatureImageSize(signatureAbsPath(sig.imagePath))
  if (!size) return null
  const heightPt = Math.min(ctx.layout.signature?.heightPt ?? 46, 90)
  const ratio = size.width / size.height
  const height = Math.min(heightPt, size.height)
  const width = Math.min(200, Math.round(height * ratio))
  return (
    <View style={styles.signatureBlock} wrap={false}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- composant Image react-pdf (pas de prop alt) */}
      <Image style={{ width, height, objectFit: 'contain' }} src={signatureAbsPath(sig.imagePath)} />
      {sig.label ? <Text style={styles.signatureLabel}>{sig.label}</Text> : null}
    </View>
  )
}

/** Données société utilisées par les PDFs (défaut : HPP_COMPANY statique). */
export type PdfCompany = {
  name: string
  address: string
  phone: string
  website: string
  nif: string | null
  rccm: string | null
  cgv: string
  legalIncomplete: boolean
  email?: string
}

const DEFAULT_PDF_COMPANY: PdfCompany = {
  name: HPP_COMPANY.name,
  address: HPP_COMPANY.address,
  phone: HPP_COMPANY.phone,
  website: HPP_COMPANY.website,
  nif: HPP_COMPANY.nif === 'À confirmer' ? null : HPP_COMPANY.nif,
  rccm: HPP_COMPANY.rccm === 'À confirmer' ? null : HPP_COMPANY.rccm,
  cgv: HPP_COMPANY.cgv,
  legalIncomplete: HPP_COMPANY.nif === 'À confirmer' || HPP_COMPANY.rccm === 'À confirmer',
}

/** Bandeau « À compléter » si NIF/RCCM manquants (B-7) — visible mais non bloquant (désactivable via template 8A). */
function NifWarningBanner({ company, force }: { company: PdfCompany; force?: boolean }) {
  if (!company.legalIncomplete || force === false) return null
  const missing = [!company.nif ? 'NIF' : null, !company.rccm ? 'RCCM' : undefined].filter(Boolean).join(' / ')
  return (
    <View style={styles.voidReason}>
      <Text>DOCUMENT A COMPLETER : {missing} non configure — renseignez la configuration entreprise avant diffusion officielle.</Text>
    </View>
  )
}

/** Variables de substitution {{...}} pour un document (company + client + doc). */
function docVars(d: QuotePdfData, c: PdfCompany, kind: 'QUOTE' | 'INVOICE' = 'QUOTE'): Record<string, string> {
  return buildTemplateVariables({
    client: d.client,
    document: {
      kind,
      reference: d.number,
      total: d.total,
      currency: d.currency,
      totalFormatted: formatAmount(d.total, d.currency),
      date: d.issuedOn,
    },
    company: { name: c.name, nif: c.nif, rccm: c.rccm, address: c.address, phone: c.phone, email: c.email ?? '', website: c.website },
  })
}

function PartyBlock({ title, name, lines }: { title: string; name: string; lines: (string | null | undefined)[] }) {
  return (
    <View style={styles.party}>
      <Text style={styles.partyTitle}>{title}</Text>
      <Text style={styles.partyName}>{name}</Text>
      {lines.filter(Boolean).map((l, i) => (
        <Text key={i} style={styles.partyLine}>{l}</Text>
      ))}
    </View>
  )
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '—'
  const date = typeof d === 'string' ? new Date(d) : d
  return date.toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' })
}

/** WinAnsi (Helvetica) ne couvre pas → ≈ ⚠ etc. — remplacements sûrs pour tout texte PDF. */
function sanitize(s: string): string {
  return s.replace(/→/g, '->').replace(/≈/g, 'soit env. ').replace(/[\u2260-\u22FF\u2190-\u21FF\u2600-\u27BF]/g, '').replace(/\u00A0/g, ' ')
}

export interface PdfLine {
  description: string
  quantity: number
  unitPrice: number
  total: number
}

export interface PdfParty {
  name: string
  address?: string | null
  city?: string | null
  country?: string | null
  phone?: string | null
  email?: string | null
  nif?: string | null
  rccm?: string | null
}

export interface QuotePdfData {
  number: string
  status: string
  currency: string
  exchangeRate?: number | null
  lines: PdfLine[]
  subtotal: number
  discountAmount?: number
  taxAmount?: number
  total: number
  notesPublic?: string | null
  expiresAt: Date | string | null
  issuedOn: Date
  client: PdfParty
}

export function QuotePdfDoc({ d, company, ctx }: { d: QuotePdfData; company?: PdfCompany; ctx?: DocumentContext | null }) {
  const c = company ?? DEFAULT_PDF_COMPANY
  const accent = ctx?.layout.accentColor ?? ACCENT_HISTORIQUE
  const vars = ctx ? docVars(d, c) : {}
  return (
    <Document title={`Devis ${d.number}`}>
      <Page size="A4" style={styles.page}>
        <NifWarningBanner company={c} force={ctx ? ctx.layout.showNifBanner : undefined} />
        <View style={styles.header}>
          <BrandBlock company={c} logoAbsPath={ctx?.logoAbsPath} accent={accent} />
          <View>
            <Text style={[styles.docTitle, ctx?.layout.accentColor ? { color: accent } : undefined]}>DEVIS</Text>
            <Text style={[styles.docRef, ctx?.layout.accentColor ? { color: accent } : undefined]}>{d.number}</Text>
            <Text style={styles.metaBox}>Émis le {fmtDate(d.issuedOn)}</Text>
            <Text style={styles.metaBox}>Valable jusqu&apos;au {fmtDate(d.expiresAt)}</Text>
          </View>
        </View>
        {ctx ? <TemplateHeaderBanner ctx={ctx} vars={vars} accent={accent} /> : null}
        <View style={styles.parties}>
          <PartyBlock
            title="Émetteur"
            name={c.name}
            lines={[c.address, `NIF : ${c.nif ?? 'À confirmer'}`, `RCCM : ${c.rccm ?? 'À confirmer'}`, c.phone]}
          />
          <PartyBlock title="Client" name={d.client.name} lines={[d.client.address, d.client.phone ?? undefined, d.client.email ?? undefined]} />
        </View>
        <View style={[styles.tableHeader, ctx?.layout.accentColor ? { backgroundColor: accent } : undefined]}>
          <Text style={styles.colDesc}>Description</Text>
          <Text style={styles.colQty}>Qté</Text>
          <Text style={styles.colUnit}>Prix unitaire</Text>
          <Text style={styles.colTotal}>Total</Text>
        </View>
        {d.lines.map((l, i) => (
          <View key={i} style={styles.row} wrap={false}>
            <Text style={styles.colDesc}>{sanitize(l.description)}</Text>
            <Text style={styles.colQty}>{l.quantity}</Text>
            <Text style={styles.colUnit}>{formatAmount(l.unitPrice, d.currency)}</Text>
            <Text style={styles.colTotal}>{formatAmount(l.total, d.currency)}</Text>
          </View>
        ))}
        <View style={styles.totals}>
          <View style={styles.totalLine}>
            <Text style={styles.totalLabel}>Sous-total</Text>
            <Text style={styles.totalValue}>{formatAmount(d.subtotal, d.currency)}</Text>
          </View>
          {d.discountAmount ? (
            <View style={styles.totalLine}>
              <Text style={styles.totalLabel}>Remise</Text>
              <Text style={styles.totalValue}>-{formatAmount(d.discountAmount, d.currency)}</Text>
            </View>
          ) : null}
          {d.taxAmount ? (
            <View style={styles.totalLine}>
              <Text style={styles.totalLabel}>TVA</Text>
              <Text style={styles.totalValue}>{formatAmount(d.taxAmount, d.currency)}</Text>
            </View>
          ) : null}
          <View style={[styles.grandTotal, ctx?.layout.accentColor ? { backgroundColor: accent } : undefined]}>
            <Text>TOTAL</Text>
            <Text>{formatAmount(d.total, d.currency)}</Text>
          </View>
          {d.currency === 'CDF' && d.exchangeRate ? (
            <Text style={styles.legalMention}>
              Total : {formatAmount(d.total, 'CDF')} (soit env. {formatAmount(Math.round((d.total / d.exchangeRate) * 100) / 100, 'USD')} au taux de {d.exchangeRate} CDF/USD)
            </Text>
          ) : null}
        </View>
        {d.notesPublic ? (
          <View style={styles.notes}>
            <Text style={styles.notesTitle}>Notes</Text>
            <Text>{d.notesPublic}</Text>
          </View>
        ) : null}
        {ctx ? <SignatureBlock ctx={ctx} /> : null}
        {ctx && !ctx.layout.showPaymentMethods ? null : (
          <View style={styles.notes}>
            <Text style={styles.notesTitle}>Modalités de paiement acceptées</Text>
            <Text>{HPP_COMPANY.paymentMethods.join(' · ')}</Text>
          </View>
        )}
        {ctx && !ctx.layout.showCgv ? null : <Text style={styles.legalMention}>{c.cgv}</Text>}
        <View style={styles.footer}>
          {ctx ? <TemplateFooterLines ctx={ctx} vars={vars} /> : null}
          {ctx && !ctx.layout.showLegalFooter ? null : (
            <Text>{c.name} · {c.address} · NIF {c.nif ?? 'À confirmer'} · RCCM {c.rccm ?? 'À confirmer'}</Text>
          )}
          <Text>Document généré par la plateforme HPP ({c.website}) — devis {d.number}</Text>
        </View>
      </Page>
    </Document>
  )
}

export interface InvoicePdfData extends QuotePdfData {
  issuedAt: Date | string | null
  dueAt: Date | string | null
  amountPaid?: number
  orderId?: string | null
}

function InvoiceCommon({ d, company, ctx, kind }: { d: InvoicePdfData; company: PdfCompany; ctx?: DocumentContext | null; kind: 'INVOICE' | 'VOID' }) {
  const c = company
  const accent = ctx?.layout.accentColor ?? ACCENT_HISTORIQUE
  const vars = ctx ? docVars(d, c, 'INVOICE') : {}
  return (
    <>
      <View style={styles.header}>
        <BrandBlock company={c} logoAbsPath={ctx?.logoAbsPath} accent={accent} />
        <View>
          <Text style={[styles.docTitle, ctx?.layout.accentColor ? { color: accent } : undefined]}>FACTURE</Text>
          <Text style={[styles.docRef, ctx?.layout.accentColor ? { color: accent } : undefined]}>{d.number}</Text>
          <Text style={styles.metaBox}>Émise le {fmtDate(d.issuedAt)}</Text>
          <Text style={styles.metaBox}>Échéance : {fmtDate(d.dueAt)}</Text>
        </View>
      </View>
      {ctx ? <TemplateHeaderBanner ctx={ctx} vars={vars} accent={accent} /> : null}
      <View style={styles.parties}>
        <PartyBlock
          title="Émetteur"
          name={c.name}
          lines={[c.address, `NIF : ${c.nif ?? 'À confirmer'}`, `RCCM : ${c.rccm ?? 'À confirmer'}`, c.phone]}
        />
        <PartyBlock
          title="Client"
          name={d.client.name}
          lines={[
            d.client.address,
            d.client.phone ?? undefined,
            d.client.email ?? undefined,
            d.client.nif ? `NIF : ${d.client.nif}` : undefined,
            d.client.rccm ? `RCCM : ${d.client.rccm}` : undefined,
          ]}
        />
      </View>
      <View style={[styles.tableHeader, ctx?.layout.accentColor ? { backgroundColor: accent } : undefined]}>
        <Text style={styles.colDesc}>Description</Text>
        <Text style={styles.colQty}>Qté</Text>
        <Text style={styles.colUnit}>Prix unitaire</Text>
        <Text style={styles.colTotal}>Total</Text>
      </View>
      {d.lines.map((l, i) => (
        <View key={i} style={styles.row} wrap={false}>
          <Text style={styles.colDesc}>{l.description}</Text>
          <Text style={styles.colQty}>{l.quantity}</Text>
          <Text style={styles.colUnit}>{formatAmount(l.unitPrice, d.currency)}</Text>
          <Text style={styles.colTotal}>{formatAmount(l.total, d.currency)}</Text>
        </View>
      ))}
      <View style={styles.totals}>
        <View style={styles.totalLine}>
          <Text style={styles.totalLabel}>Sous-total</Text>
          <Text style={styles.totalValue}>{formatAmount(d.subtotal, d.currency)}</Text>
        </View>
        {d.discountAmount ? (
          <View style={styles.totalLine}>
            <Text style={styles.totalLabel}>Remise</Text>
            <Text style={styles.totalValue}>-{formatAmount(d.discountAmount, d.currency)}</Text>
          </View>
        ) : null}
        {d.taxAmount ? (
          <View style={styles.totalLine}>
            <Text style={styles.totalLabel}>TVA</Text>
            <Text style={styles.totalValue}>{formatAmount(d.taxAmount, d.currency)}</Text>
          </View>
        ) : null}
        <View style={[styles.grandTotal, ctx?.layout.accentColor ? { backgroundColor: accent } : undefined]}>
          <Text>TOTAL</Text>
          <Text>{formatAmount(d.total, d.currency)}</Text>
        </View>
        {d.currency === 'CDF' && d.exchangeRate ? (
          <Text style={styles.legalMention}>
            Total : {formatAmount(d.total, 'CDF')} (soit env. {formatAmount(Math.round((d.total / d.exchangeRate) * 100) / 100, 'USD')} au taux de {d.exchangeRate} CDF/USD)
          </Text>
        ) : null}
        {d.amountPaid != null && d.amountPaid > 0 ? (
          <View style={styles.totalLine}>
            <Text style={styles.totalLabel}>Déjà payé</Text>
            <Text style={styles.totalValue}>{formatAmount(d.amountPaid, d.currency)}</Text>
          </View>
        ) : null}
      </View>
      {d.notesPublic ? (
        <View style={styles.notes}>
          <Text style={styles.notesTitle}>Notes</Text>
          <Text>{d.notesPublic}</Text>
        </View>
      ) : null}
      {ctx ? <SignatureBlock ctx={ctx} /> : null}
      {ctx && !ctx.layout.showPaymentMethods ? null : (
        <View style={styles.notes}>
          <Text style={styles.notesTitle}>Modalités de paiement acceptées</Text>
          <Text>{HPP_COMPANY.paymentMethods.join(' · ')}</Text>
        </View>
      )}
      {ctx && !ctx.layout.showCgv ? null : <Text style={styles.legalMention}>{c.cgv}</Text>}
      <Text style={styles.legalMention}>
        Facture émise le {fmtDate(d.issuedAt)} — immuable. Numéro légal {d.number} conservé même en cas d&apos;annulation.
      </Text>
      <View style={styles.footer}>
        {ctx ? <TemplateFooterLines ctx={ctx} vars={vars} /> : null}
        {ctx && !ctx.layout.showLegalFooter ? null : (
          <Text>{c.name} · {c.address} · NIF {c.nif ?? 'À confirmer'} · RCCM {c.rccm ?? 'À confirmer'}</Text>
        )}
        <Text>Document généré par la plateforme HPP ({c.website}) — facture {d.number}</Text>
      </View>
    </>
  )
}

export function InvoicePdfDoc({ d, company, ctx }: { d: InvoicePdfData; company?: PdfCompany; ctx?: DocumentContext | null }) {
  return (
    <Document title={`Facture ${d.number}`}>
      <Page size="A4" style={styles.page}>
        <InvoiceCommon d={d} company={company ?? DEFAULT_PDF_COMPANY} ctx={ctx} kind="INVOICE" />
      </Page>
    </Document>
  )
}

export function VoidInvoicePdfDoc({ d, company, ctx }: { d: InvoicePdfData & { voidReason: string; voidedAt: Date | string }; company?: PdfCompany; ctx?: DocumentContext | null }) {
  return (
    <Document title={`Facture ${d.number} — ANNULÉE`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.voidBanner}><Text>FACTURE ANNULÉE</Text></View>
        <View style={styles.voidReason}>
          <Text>Motif d&apos;annulation : {d.voidReason}</Text>
          <Text>Annulée le {fmtDate(d.voidedAt)} — le numéro {d.number} reste consommé et n&apos;est jamais réutilisé.</Text>
        </View>
        <InvoiceCommon d={d} company={company ?? DEFAULT_PDF_COMPANY} ctx={ctx} kind="VOID" />
      </Page>
    </Document>
  )
}

/** Rend le buffer PDF (serveur uniquement). Gère Buffer direct ET stream (comportement variable du runtime). */
async function renderToBuffer(doc: React.ReactElement): Promise<Uint8Array> {
  const out = await (pdf(doc as any).toBuffer() as unknown)
  if (out instanceof Uint8Array) return out
  if (out && typeof (out as { pipe?: unknown }).pipe === 'function') {
    const chunks: Uint8Array[] = []
    for await (const chunk of out as unknown as AsyncIterable<Uint8Array>) {
      chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk))
    }
    const total = chunks.reduce((s, c) => s + c.byteLength, 0)
    const merged = new Uint8Array(total)
    let offset = 0
    for (const c of chunks) {
      merged.set(c, offset)
      offset += c.byteLength
    }
    return merged
  }
  throw new Error('PDF render : sortie inattendue')
}

function toPdfCompany(c: CompanyData): PdfCompany {
  return { name: c.name, address: c.address, phone: c.phone, website: c.website, nif: c.nif, rccm: c.rccm, cgv: c.cgv, legalIncomplete: c.legalIncomplete, email: c.email }
}

/**
 * Phase 8A — les renderers acceptent un `ctx` pré-résolu (issu de prewarmDocumentContext
 * AVANT une transaction SQLite). Sans ctx fourni ⇒ résolution à la volée (preview,
 * appels hors tx). ctx = null ⇒ fallback historique strict (rendu Phase 3 à l'octet près).
 * Le sceau sha256 de la signature est revérifié à chaque rendu (SIGNATURE_SEAL_BROKEN).
 */
async function resolveCtx(docType: 'QUOTE' | 'INVOICE', ctx?: DocumentContext | null): Promise<DocumentContext | null> {
  const resolved = ctx === undefined ? await resolveDocumentContext(docType) : ctx
  if (resolved?.signature) {
    verifySignatureSeal(resolved.signature.imagePath, resolved.signature.imageHash, resolved.templateName)
  }
  return resolved ?? null
}

export async function renderQuotePdf(d: QuotePdfData, ctx?: DocumentContext | null): Promise<Uint8Array> {
  const company = toPdfCompany(await getCompanyData())
  const c = await resolveCtx('QUOTE', ctx)
  return renderToBuffer(<QuotePdfDoc d={d} company={company} ctx={c} />)
}

export async function renderInvoicePdf(d: InvoicePdfData, ctx?: DocumentContext | null): Promise<Uint8Array> {
  const company = toPdfCompany(await getCompanyData())
  const c = await resolveCtx('INVOICE', ctx)
  return renderToBuffer(<InvoicePdfDoc d={d} company={company} ctx={c} />)
}

export async function renderVoidInvoicePdf(d: InvoicePdfData & { voidReason: string; voidedAt: Date | string }, ctx?: DocumentContext | null): Promise<Uint8Array> {
  const company = toPdfCompany(await getCompanyData())
  const c = await resolveCtx('INVOICE', ctx)
  return renderToBuffer(<VoidInvoicePdfDoc d={d} company={company} ctx={c} />)
}
