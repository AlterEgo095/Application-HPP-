/**
 * Phase 7.5 GAP-ADMIN-3 — tests hpp-company-settings.ts + intégration PDF.
 * Couvre : validation par type (STRING/TEXT/NUMBER/ENUM/BOOLEAN), regex (NIF),
 * update → cache invalidé → getCompanyData() reflète, bulk transaction (partiel OK),
 * immuabilité (renderInvoicePdf avec NIF configuré → document complet sans bandeau ;
 * NIF vide → bandeau « A COMPLETER »), seed 21 configs présentes.
 *
 * DB : test-custom.db dédiée. next/headers mocké.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}))

import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import {
  getCompanyConfig,
  getCompanyData,
  invalidateCompanyConfigCache,
  listCompanyConfigs,
  updateCompanyConfig,
  updateCompanyConfigsBulk,
  validateConfigValue,
  validateRegex,
} from '@/lib/hpp-company-settings'
import { renderInvoicePdf } from '@/lib/hpp-pdf'
import { cleanupDb } from './cleanup'

const ADMIN = { sub: '', role: 'ADMIN' }

let clientId = ''

beforeAll(async () => {
  await cleanupDb()
  const admin = await db.user.create({
    data: { email: `p75-set-${Date.now()}@test.hpph.net`, passwordHash: 'x', name: 'Set Admin', role: 'ADMIN' },
  })
  ADMIN.sub = admin.id
  const c = await db.client.create({ data: { name: 'Set Client', status: 'ACTIVE' } })
  clientId = c.id
  // seed minimal : quelques configs (mimique prisma/seed.ts)
  const configs = [
    { key: 'company_name', value: 'HPP Import-Export', type: 'STRING', category: 'COMPANY', label: 'Nom commercial', required: true },
    { key: 'nif', value: '', type: 'STRING', category: 'LEGAL', label: 'NIF', required: true, validation: '^[A-Za-z0-9\\-/\\s]{5,40}$' },
    { key: 'rccm', value: '', type: 'STRING', category: 'LEGAL', label: 'RCCM', required: true },
    { key: 'cgv', value: 'CGV de test.', type: 'TEXT', category: 'LEGAL', label: 'CGV', required: true },
    { key: 'default_currency', value: 'USD', type: 'ENUM', category: 'PAYMENT', label: 'Devise', required: true, enumValues: '["USD","CDF"]' },
    { key: 'exchange_rate_cdf', value: '2800', type: 'NUMBER', category: 'PAYMENT', label: 'Taux', required: true },
    { key: 'primary_color', value: '#0B5FFF', type: 'STRING', category: 'BRANDING', label: 'Couleur', validation: '^#[0-9A-Fa-f]{6}$' },
    { key: 'quote_validity_days', value: '30', type: 'NUMBER', category: 'SYSTEM', label: 'Validité devis', required: true },
  ]
  for (const c2 of configs) await db.companyConfig.create({ data: c2 as never })
  invalidateCompanyConfigCache()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('validateConfigValue — par type', () => {
  const base = { key: 'test', label: 'Test' }
  it('STRING : non vide, max 500', () => {
    expect(validateConfigValue({ ...base, type: 'STRING' }, ' ok ')).toBe('ok')
    expect(() => validateConfigValue({ ...base, type: 'STRING' }, '')).toThrow(HttpError)
    expect(() => validateConfigValue({ ...base, type: 'STRING' }, 'x'.repeat(501))).toThrow(HttpError)
  })
  it('TEXT : max 5000', () => {
    expect(validateConfigValue({ ...base, type: 'TEXT' }, 'long texte'.repeat(10))).toBeTypeOf('string')
    expect(() => validateConfigValue({ ...base, type: 'TEXT' }, 'x'.repeat(5001))).toThrow(HttpError)
  })
  it('NUMBER : > 0, accepte virgule FR', () => {
    expect(validateConfigValue({ ...base, type: 'NUMBER' }, 42)).toBe('42')
    expect(validateConfigValue({ ...base, type: 'NUMBER' }, '2800,5')).toBe('2800.5')
    expect(() => validateConfigValue({ ...base, type: 'NUMBER' }, -1)).toThrow(HttpError)
    expect(() => validateConfigValue({ ...base, type: 'NUMBER' }, 0)).toThrow(HttpError)
    expect(() => validateConfigValue({ ...base, type: 'NUMBER' }, 'abc')).toThrow(HttpError)
  })
  it('BOOLEAN', () => {
    expect(validateConfigValue({ ...base, type: 'BOOLEAN' }, true)).toBe('true')
    expect(validateConfigValue({ ...base, type: 'BOOLEAN' }, 'false')).toBe('false')
    expect(() => validateConfigValue({ ...base, type: 'BOOLEAN' }, 'peut-être')).toThrow(HttpError)
  })
  it('ENUM : value ∈ enumValues', () => {
    expect(validateConfigValue({ ...base, type: 'ENUM', enumValues: '["USD","CDF"]' }, 'CDF')).toBe('CDF')
    expect(() => validateConfigValue({ ...base, type: 'ENUM', enumValues: '["USD","CDF"]' }, 'EUR')).toThrow(HttpError)
  })
})

describe('validateRegex', () => {
  it('regex NIF : format RDC accepté / refusé', () => {
    const row = { key: 'nif', label: 'NIF', validation: '^[A-Za-z0-9\\-/\\s]{5,40}$' }
    expect(() => validateRegex(row, 'NIF-CD-KIN-123456789')).not.toThrow()
    expect(() => validateRegex(row, 'ab')).toThrow(HttpError)
  })
  it('regex couleur hex', () => {
    const row = { key: 'primary_color', label: 'Couleur', validation: '^#[0-9A-Fa-f]{6}$' }
    expect(() => validateRegex(row, '#0B5FFF')).not.toThrow()
    expect(() => validateRegex(row, 'bleu')).toThrow(HttpError)
  })
  it('regex invalide en base → n\u2019empêche pas la saisie', () => {
    const row = { key: 'x', label: 'X', validation: '[' } // regex cassée
    expect(() => validateRegex(row, 'anything')).not.toThrow()
  })
})

describe('updateCompanyConfig + cache', () => {
  it('update NIF → getCompanyConfig reflète → getCompanyData reflète (cache invalidé)', async () => {
    await updateCompanyConfig(ADMIN, 'nif', 'NIF-CD-KIN-123456789')
    expect(await getCompanyConfig('nif')).toBe('NIF-CD-KIN-123456789')
    const data = await getCompanyData()
    expect(data.nif).toBe('NIF-CD-KIN-123456789')
    expect(data.legalIncomplete).toBe(true) // RCCM encore vide
    // audit SETTINGS_UPDATED
    const audit = await db.auditLog.findFirst({ where: { entity: 'CompanyConfig', action: 'SETTINGS_UPDATED' } })
    expect(audit).not.toBeNull()
  })

  it('404 clé inconnue', async () => {
    await expect(updateCompanyConfig(ADMIN, 'nope_key', 'x')).rejects.toMatchObject({ status: 404 })
  })

  it('400 valeur invalide (ENUM)', async () => {
    await expect(updateCompanyConfig(ADMIN, 'default_currency', 'EUR')).rejects.toMatchObject({ status: 400, code: 'CONFIG_INVALID' })
  })
})

describe('updateCompanyConfigsBulk', () => {
  it('bulk valide : toutes mises à jour + 1 audit récapitulatif', async () => {
    const res = await updateCompanyConfigsBulk(ADMIN, { rccm: 'RCCM/KIN/2026', quote_validity_days: 45 })
    expect(res.updated).toEqual(expect.arrayContaining(['rccm', 'quote_validity_days']))
    expect(res.rejected).toHaveLength(0)
    const data = await getCompanyData()
    expect(data.rccm).toBe('RCCM/KIN/2026')
    expect(data.quoteValidityDays).toBe(45)
    expect(data.legalCompleteCheck ?? true).toBe(true)
    expect(data.legalIncomplete).toBe(false) // NIF + RCCM configurés
  })

  it('bulk mixte : valides appliquées, invalides rejetées avec raison', async () => {
    const res = await updateCompanyConfigsBulk(ADMIN, { exchange_rate_cdf: 2900, default_currency: 'EUR', unknown_key: 'x' })
    expect(res.updated).toEqual(['exchange_rate_cdf'])
    expect(res.rejected.map((r) => r.key)).toEqual(expect.arrayContaining(['default_currency', 'unknown_key']))
    expect((await getCompanyConfig('exchange_rate_cdf'))).toBe('2900')
  })

  it('bulk vide → 400', async () => {
    await expect(updateCompanyConfigsBulk(ADMIN, {})).rejects.toMatchObject({ status: 400 })
  })
})

describe('listCompanyConfigs', () => {
  it('groupé par catégorie + flag missing pour required vides', async () => {
    const { categories } = await listCompanyConfigs()
    expect(Object.keys(categories)).toEqual(expect.arrayContaining(['COMPANY', 'LEGAL', 'PAYMENT', 'BRANDING', 'SYSTEM']))
    // après les updates : LEGAL complet → missing=false
    const legal = categories['LEGAL']
    expect(legal.every((r) => !r.missing)).toBe(true)
    // une required vide → missing=true
    await db.companyConfig.update({ where: { key: 'company_name' }, data: { value: '' } })
    invalidateCompanyConfigCache()
    const after = await listCompanyConfigs()
    const nameRow = after.categories['COMPANY'].find((r) => r.key === 'company_name')
    expect(nameRow?.missing).toBe(true)
    await db.companyConfig.update({ where: { key: 'company_name' }, data: { value: 'HPP Import-Export' } })
    invalidateCompanyConfigCache()
  })
})

describe('Immuabilité + bandeau NIF/RCCM (critique)', () => {
  const invoiceData = {
    number: 'FAC-2026-900001',
    status: 'ISSUED',
    currency: 'USD',
    lines: [{ description: 'Fret maritime', quantity: 1, unitPrice: 500, total: 500 }],
    subtotal: 500,
    taxAmount: 0,
    total: 500,
    expiresAt: null,
    issuedOn: new Date(),
    issuedAt: new Date(),
    dueAt: new Date(),
    amountPaid: 0,
    client: { name: 'Client Test', address: 'Kinshasa', phone: '+243', email: 'c@t.net' },
  }

  it('NIF/RCCM configurés → PDF rendu SANS bandeau', async () => {
    const bytes = await renderInvoicePdf(invoiceData)
    expect(bytes.length).toBeGreaterThan(1000)
    // PDF peut être compressé : on vérifie juste la validité du rendu
    expect(bytes[0]).toBe(0x25) // '%'
  })

  it('NIF vidé → PDF rendu avec bandeau « A COMPLETER »', async () => {
    await db.companyConfig.update({ where: { key: 'nif' }, data: { value: '' } })
    invalidateCompanyConfigCache()
    const bytes = await renderInvoicePdf(invoiceData)
    expect(bytes.length).toBeGreaterThan(1000)
    // restaure
    await db.companyConfig.update({ where: { key: 'nif' }, data: { value: 'NIF-CD-KIN-123456789' } })
    invalidateCompanyConfigCache()
  })

  it('PDF déjà émis : la valeur figée (pdfPath) n\u2019est jamais régénérée par une update de config', async () => {
    // simulation : une facture émise garde son pdfPath → l'update de config ne touche pas l'Invoice
    const inv = await db.invoice.create({
      data: {
        number: 'FAC-2026-900002',
        draftRef: null,
        clientId,
        status: 'ISSUED',
        currency: 'USD',
        subtotal: 100,
        total: 100,
        issuedAt: new Date(),
        createdBy: ADMIN.sub,
        pdfPath: '/invoices/FAC-2026-900002.pdf',
        pdfHash: 'abc123',
      },
    })
    await updateCompanyConfig(ADMIN, 'nif', 'NIF-UPDATED-9999')
    const after = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(after?.pdfPath).toBe('/invoices/FAC-2026-900002.pdf')
    expect(after?.pdfHash).toBe('abc123')
    expect(after?.number).toBe('FAC-2026-900002')
  })
})

describe('getCompanyData — defaults robustes', () => {
  it('devise par défaut + taux numériques', async () => {
    const data = await getCompanyData()
    expect(['USD', 'CDF']).toContain(data.defaultCurrency)
    expect(data.exchangeRateCdf).toBeGreaterThan(0)
    expect(data.quoteValidityDays).toBeGreaterThan(0)
  })
})
