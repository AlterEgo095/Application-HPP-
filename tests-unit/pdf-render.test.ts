/**
 * Phase 7.8 — coverage hpp-pdf (rendu PDF @react-pdf/renderer, SERVER-ONLY) :
 * renderQuotePdf, renderInvoicePdf (montants payés + devise CDF avec taux),
 * renderVoidInvoicePdf (bandeau + motif), sanitize WinAnsi (→/≈/émojis via
 * descriptions), client avec NIF/RCCM. Vrai moteur de rendu — assert %PDF- + taille.
 * Aucune écriture disque, aucun réseau (fonts standard Helvetica embarquées).
 */
import { describe, expect, it } from 'vitest'
import { renderInvoicePdf, renderQuotePdf, renderVoidInvoicePdf } from '@/lib/hpp-pdf'

const BASE_LINE = { description: 'Fret aérien Kinshasa → Dubaï (≈ 12 kg)', quantity: 2, unitPrice: 250, total: 500 }

describe('renderQuotePdf (Phase 7.8)', () => {
  it('devis USD : buffer %PDF- valide, caractères spéciaux sanitizés sans erreur', async () => {
    const buf = await renderQuotePdf({
      number: 'DEV-2026-0142',
      status: 'DRAFT',
      currency: 'USD',
      lines: [BASE_LINE],
      subtotal: 500,
      discountAmount: 50,
      taxAmount: 72,
      total: 522,
      notesPublic: 'Valable 30 jours ★ délai de livraison indicatif',
      expiresAt: new Date('2026-12-31'),
      issuedOn: new Date('2026-06-15'),
      client: { name: 'Import SARL', address: '12 av. du Commerce', city: 'Kinshasa', country: 'RDC', phone: '+243 810 000 001', email: 'client@hpph.net' },
    })
    expect(buf.byteLength).toBeGreaterThan(500)
    expect(new TextDecoder().decode(buf.slice(0, 5))).toBe('%PDF-')
  })

  it('devis sans remise/TVA/notes + dates null → rendu OK (branches falsy)', async () => {
    const buf = await renderQuotePdf({
      number: 'DEV-2026-0143',
      status: 'DRAFT',
      currency: 'USD',
      lines: [{ description: 'Simple', quantity: 1, unitPrice: 10, total: 10 }],
      subtotal: 10,
      total: 10,
      notesPublic: null,
      expiresAt: null,
      issuedOn: new Date(),
      client: { name: 'Client minimal' },
    })
    expect(buf.byteLength).toBeGreaterThan(500)
  })

  it('devis CDF avec taux → mention de conversion USD incluse', async () => {
    const buf = await renderQuotePdf({
      number: 'DEV-2026-0144',
      status: 'SENT',
      currency: 'CDF',
      exchangeRate: 2850,
      lines: [{ description: 'Groupage maritime', quantity: 1, unitPrice: 285000, total: 285000 }],
      subtotal: 285000,
      total: 285000,
      notesPublic: null,
      expiresAt: null,
      issuedOn: new Date(),
      client: { name: 'Client CDF' },
    })
    expect(buf.byteLength).toBeGreaterThan(500)
    expect(new TextDecoder().decode(buf.slice(0, 5))).toBe('%PDF-')
  })

  it('dates string acceptées (expiresAt en ISO)', async () => {
    const buf = await renderQuotePdf({
      number: 'DEV-2026-0145',
      status: 'DRAFT',
      currency: 'USD',
      lines: [{ description: 'Ligne', quantity: 1, unitPrice: 1, total: 1 }],
      subtotal: 1,
      total: 1,
      notesPublic: null,
      expiresAt: '2026-08-01T00:00:00.000Z',
      issuedOn: new Date(),
      client: { name: 'Client dates string' },
    })
    expect(buf.byteLength).toBeGreaterThan(500)
  })
})

describe('renderInvoicePdf (Phase 7.8)', () => {
  it('facture ISSUED avec amountPaid + client NIF/RCCM → buffer valide', async () => {
    const buf = await renderInvoicePdf({
      number: 'FAC-2026-0007',
      status: 'ISSUED',
      currency: 'USD',
      lines: [BASE_LINE, { description: 'Dédouanement', quantity: 1, unitPrice: 300, total: 300 }],
      subtotal: 800,
      discountAmount: 80,
      taxAmount: 115.2,
      total: 835.2,
      amountPaid: 300,
      notesPublic: null,
      expiresAt: null,
      issuedOn: new Date('2026-07-01'),
      issuedAt: new Date('2026-07-01'),
      dueAt: new Date('2026-07-31'),
      client: { name: 'Import SARL', nif: 'NIF-2026-001', rccm: 'RCCM/KIN/2026/001', email: 'client@hpph.net' },
    })
    expect(buf.byteLength).toBeGreaterThan(500)
    expect(new TextDecoder().decode(buf.slice(0, 5))).toBe('%PDF-')
  })

  it('facture CDF avec taux + amountPaid 0 (branche falsy) → OK', async () => {
    const buf = await renderInvoicePdf({
      number: 'FAC-2026-0008',
      status: 'ISSUED',
      currency: 'CDF',
      exchangeRate: 2850,
      lines: [{ description: 'Ligne CDF', quantity: 1, unitPrice: 100000, total: 100000 }],
      subtotal: 100000,
      total: 100000,
      amountPaid: 0,
      notesPublic: null,
      expiresAt: null,
      issuedOn: new Date(),
      issuedAt: new Date(),
      dueAt: null,
      client: { name: 'Client CDF' },
    })
    expect(buf.byteLength).toBeGreaterThan(500)
  })
})

describe('renderVoidInvoicePdf (Phase 7.8)', () => {
  it('facture annulée : bandeau + motif + numéro conservé → buffer valide', async () => {
    const buf = await renderVoidInvoicePdf({
      number: 'FAC-2026-0007',
      status: 'VOID',
      currency: 'USD',
      lines: [BASE_LINE],
      subtotal: 500,
      discountAmount: 0,
      taxAmount: 0,
      total: 500,
      amountPaid: 0,
      notesPublic: null,
      expiresAt: null,
      issuedOn: new Date('2026-07-01'),
      issuedAt: new Date('2026-07-01'),
      dueAt: new Date('2026-07-31'),
      client: { name: 'Import SARL' },
      voidReason: 'Erreur de saisie du montant — réémission prévue sous référence séparée',
      voidedAt: new Date('2026-07-02'),
    })
    expect(buf.byteLength).toBeGreaterThan(500)
    expect(new TextDecoder().decode(buf.slice(0, 5))).toBe('%PDF-')
  })

  it('voidedAt en string ISO accepté', async () => {
    const buf = await renderVoidInvoicePdf({
      number: 'FAC-2026-0009',
      status: 'VOID',
      currency: 'USD',
      lines: [{ description: 'Ligne', quantity: 1, unitPrice: 10, total: 10 }],
      subtotal: 10,
      total: 10,
      notesPublic: null,
      expiresAt: null,
      issuedOn: new Date(),
      issuedAt: null,
      dueAt: null,
      client: { name: 'Client void' },
      voidReason: 'Motif d annulation minimal',
      voidedAt: '2026-07-03T10:00:00.000Z',
    })
    expect(buf.byteLength).toBeGreaterThan(500)
  })
})
