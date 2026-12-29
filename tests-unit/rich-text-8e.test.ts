/**
 * Phase 8E-1 — éditeur riche + variables + templates texte + historique versions.
 * Couverture : buildTemplateVariables (whitelist + nouvelles variables 8E),
 * sanitizeRichText (DOMPurify serveur : script/img onerror/iframe strippés),
 * htmlToPdfLines (substitution variables, inconnue → vide + log VARIABLE_UNKNOWN),
 * CRUD TextTemplate (sanitize avant stockage, isDefault unique par catégorie,
 * soft-delete), TextVersion (diff → version, TTL 10, restauration = nouvelle
 * version), rendu PDF notes HTML avec variables résolues.
 */
import { describe, expect, it, vi, afterEach, beforeAll, afterAll } from 'vitest'
import { inflateSync } from 'zlib'
import { db } from '@/lib/db'
import {
  buildTemplateVariables,
  sanitizeRichText,
  sanitizeTemplateHtml,
  looksLikeHtml,
  htmlToPdfLines,
} from '@/lib/hpp-document-templates'
import {
  TEXT_TEMPLATE_CATEGORIES,
  TEXT_VERSION_TTL,
  createTextTemplate,
  listTextTemplates,
  getTextTemplate,
  updateTextTemplate,
  archiveTextTemplate,
  recordTextVersion,
  listTextVersions,
  restoreTextVersion,
  purgeOldTextVersions,
} from '@/lib/hpp-text-templates'
import { renderQuotePdf } from '@/lib/hpp-pdf'
import { HttpError } from '@/lib/hpp-errors'

/**
 * Utilisateur réel — AuditLog.actorId est une FK vers User (PRAGMA foreign_keys=ON
 * en tests) : sans user réel, writeAuditLog échoue silencieusement et les
 * assertions d'audit échouent.
 */
let ACTOR = { sub: 'user-8e-test', role: 'ADMIN' }
beforeAll(async () => {
  const user = await db.user.create({
    data: {
      email: `e2e-8e-${Date.now()}@hpph.net`,
      passwordHash: 'x',
      name: 'Testeur 8E',
      role: 'ADMIN',
    },
  })
  ACTOR = { sub: user.id, role: 'ADMIN' }
})
afterAll(async () => {
  await db.auditLog.updateMany({ where: { actorId: ACTOR.sub }, data: { actorId: null } })
  await db.user.delete({ where: { id: ACTOR.sub } }).catch(() => {})
})

/**
 * Extrait le texte d'un PDF — streams FlateDecode inflatés puis opérandes
 * texte Tj/TJ concaténés : react-pdf émet des chaînes HEX (<4454...) ET des
 * littéraux ( ... ) séparés par des nombres de kerning — on décode tout dans
 * l'ordre du document pour reconstruire le texte visuel.
 */
function pdfText(buf: Uint8Array): string {
  const b = Buffer.from(buf)
  let inflated = ''
  let idx = 0
  for (;;) {
    const s = b.indexOf('stream', idx)
    if (s === -1) break
    const e = b.indexOf('endstream', s)
    if (e === -1) break
    const chunk = b.subarray(s + 6, e)
    const zStart = chunk.indexOf(Buffer.from([0x78]))
    if (zStart >= 0) {
      try {
        inflated += inflateSync(chunk.subarray(zStart)).toString('latin1')
      } catch {
        /* stream non-zlib → ignoré */
      }
    }
    idx = e + 9
  }
  let out = ''
  // Arrays TJ : [ <hex> kern <hex> ... ] TJ — on décode UNIQUEMENT les opérandes
  // strings (hex + littéraux) ; les nombres entre eux sont du kerning (jamais décodés)
  const tjArrayRe = /\[([^\]]*)\]\s*TJ/g
  let m: RegExpExecArray | null
  while ((m = tjArrayRe.exec(inflated)) !== null) {
    const tokRe = /<([0-9A-Fa-f\s]*)>|\((?:\\.|[^\\)])*\)/g
    let t: RegExpExecArray | null
    while ((t = tokRe.exec(m[1])) !== null) {
      if (t[0][0] === '<') {
        const hex = t[1].replace(/\s+/g, '')
        for (let i = 0; i < hex.length; i += 2) {
          out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16))
        }
      } else {
        out += t[0].slice(1, -1).replace(/\\([()\\])/g, '$1')
      }
    }
  }
  // Tj autonomes (hex ou littéral)
  const hexTjRe = /<([0-9A-Fa-f\s]*)>\s*Tj/g
  while ((m = hexTjRe.exec(inflated)) !== null) {
    const hex = m[1].replace(/\s+/g, '')
    for (let i = 0; i < hex.length; i += 2) {
      out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16))
    }
  }
  const litTjRe = /\((?:\\.|[^\\)])*\)\s*Tj/g
  while ((m = litTjRe.exec(inflated)) !== null) {
    out += m[0].replace(/\s*Tj$/, '').slice(1, -1).replace(/\\([()\\])/g, '$1')
  }
  return out
}

const COMPANY_SRC = {
  name: 'HPP SARL', nif: 'NIF-001', rccm: 'RCCM-001', address: 'Kinshasa',
  phone: '+243810000000', email: 'contact@hpph.net', website: 'hpph.net',
}

function varSrc(overrides: Partial<Parameters<typeof buildTemplateVariables>[0]> = {}) {
  return {
    client: { name: 'Import SARL', email: 'client@ex.com', address: '12 av. Commerce', nif: 'CNIF-1', rccm: 'CRCCM-1', phone: '+243991112233' },
    document: { kind: 'INVOICE' as const, reference: 'FAC-2026-0042', total: 1234.5, currency: 'USD', totalFormatted: '1 234,50 USD', date: new Date('2026-06-15') },
    company: COMPANY_SRC,
    ...overrides,
  }
}

afterEach(async () => {
  await db.textVersion.deleteMany({})
  await db.textTemplate.deleteMany({})
})

describe('8E — buildTemplateVariables (whitelist + nouvelles variables)', () => {
  it('résout chaque variable connue du document INVOICE', () => {
    const vars = buildTemplateVariables(varSrc())
    expect(vars['client.name']).toBe('Import SARL')
    expect(vars['client.email']).toBe('client@ex.com')
    expect(vars['client.phone']).toBe('+243991112233')
    expect(vars['client.nif']).toBe('CNIF-1')
    expect(vars['client.rccm']).toBe('CRCCM-1')
    expect(vars['company.name']).toBe('HPP SARL')
    expect(vars['invoice.reference']).toBe('FAC-2026-0042')
    expect(vars['invoice.total']).toBe('1234.5')
    expect(vars['invoice.totalFormatted']).toBe('1 234,50 USD')
    expect(vars['document.reference']).toBe('FAC-2026-0042')
    expect(vars['date.today']).toContain('juin')
  })

  it('variables QUOTE → invoice.* vides ; INVOICE → quote.* vides', () => {
    const asInvoice = buildTemplateVariables(varSrc())
    expect(asInvoice['quote.reference']).toBe('')
    expect(asInvoice['quote.total']).toBe('')
    const asQuote = buildTemplateVariables({
      ...varSrc(),
      document: { ...varSrc().document, kind: 'QUOTE', reference: 'DEV-2026-0007', totalFormatted: '500,00 USD' },
    })
    expect(asQuote['quote.reference']).toBe('DEV-2026-0007')
    expect(asQuote['quote.totalFormatted']).toBe('500,00 USD')
    expect(asQuote['invoice.reference']).toBe('')
  })

  it('8E — order.reference / shipment.reference / date.due', () => {
    const vars = buildTemplateVariables(varSrc({
      order: { reference: 'CMD-2026-0031' },
      shipment: { reference: 'EXP-2026-0012' },
      dueDate: new Date('2026-07-15'),
    }))
    expect(vars['order.reference']).toBe('CMD-2026-0031')
    expect(vars['shipment.reference']).toBe('EXP-2026-0012')
    expect(vars['date.due']).toContain('juillet')
  })

  it('8E — order/shipment/dueDate absents → chaînes vides (jamais undefined)', () => {
    const vars = buildTemplateVariables(varSrc())
    expect(vars['order.reference']).toBe('')
    expect(vars['shipment.reference']).toBe('')
    expect(vars['date.due']).toBe('')
  })

  it('client absent → variables client.* vides', () => {
    const vars = buildTemplateVariables({ document: varSrc().document, company: COMPANY_SRC })
    expect(vars['client.name']).toBeUndefined() // absent de la map (jamais insérées)
    expect(vars['invoice.reference']).toBe('FAC-2026-0042')
  })
})

describe('8E — sanitizeRichText (DOMPurify serveur avant DB)', () => {
  it('texte brut (sans balise) → inchangé après trim', () => {
    expect(sanitizeRichText('  Livraison sous 15 jours  ')).toBe('Livraison sous 15 jours')
  })

  it('<script> entièrement strippé', () => {
    const out = sanitizeRichText('<p>OK</p><script>alert(1)</script>')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('alert(1)')
    expect(out).toContain('OK')
  })

  it('<img onerror> strippé (balise + attribut d\u2019événement)', () => {
    const out = sanitizeRichText('<p>Texte</p><img src="x" onerror="alert(1)">')
    expect(out).not.toContain('<img')
    expect(out).not.toContain('onerror')
  })

  it('<iframe> strippé', () => {
    const out = sanitizeRichText('<iframe src="https://evil.example"></iframe><b>Reste</b>')
    expect(out).not.toContain('<iframe')
    expect(out).toContain('<b>')
  })

  it('attributs dangereux (onclick, style js:) supprimés — href http(s) conservé', () => {
    const out = sanitizeRichText('<a href="https://hpph.net" onclick="alert(1)">Lien</a>')
    expect(out).toContain('href="https://hpph.net"')
    expect(out).not.toContain('onclick')
  })

  it('cap 4000 chars (B-9)', () => {
    const long = '<p>' + 'a'.repeat(5000) + '</p>'
    expect(sanitizeRichText(long).length).toBeLessThanOrEqual(4000)
  })

  it('sanitizeTemplateHtml : même whitelist que 8A (bold/italic/listes)', () => {
    const out = sanitizeTemplateHtml('<h2>Titre</h2><ul><li><b>Gras</b> <i>italique</i></li></ul>')
    expect(out).toContain('<h2>')
    expect(out).toContain('<li>')
    expect(out).toContain('<b>')
    expect(out).toContain('<i>')
  })

  it('looksLikeHtml distingue texte brut et HTML', () => {
    expect(looksLikeHtml('Texte simple')).toBe(false)
    expect(looksLikeHtml('<p>HTML</p>')).toBe(true)
    expect(looksLikeHtml('Texte avec 2 < 3')).toBe(false)
    expect(looksLikeHtml(null)).toBe(false)
  })
})

describe('8E — htmlToPdfLines (substitution variables + VARIABLE_UNKNOWN)', () => {
  const vars = buildTemplateVariables(varSrc({ order: { reference: 'CMD-2026-0031' }, dueDate: new Date('2026-07-15') }))

  it('substitue une variable connue dans du HTML sanitizé', () => {
    const lines = htmlToPdfLines('<p>Merci <b>{{client.name}}</b> — commande {{order.reference}}</p>', vars)
    const text = lines.map((l) => l.segments.map((s) => s.text).join('')).join('\n')
    expect(text).toContain('Import SARL')
    expect(text).toContain('CMD-2026-0031')
    expect(text).not.toContain('{{')
  })

  it('variable inconnue → vide + log VARIABLE_UNKNOWN (clés seulement, jamais les valeurs)', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const lines = htmlToPdfLines('<p>Contact : {{client.secret.ssn}} fin</p>', vars)
      const text = lines.map((l) => l.segments.map((s) => s.text).join('')).join('')
      expect(text).toContain('Contact :  fin'.replace('  ', ' '))
      expect(text).not.toContain('{{client.secret.ssn}}')
      expect(spy).toHaveBeenCalledWith('[VARIABLE_UNKNOWN]', 'client.secret.ssn')
    } finally {
      spy.mockRestore()
    }
  })

  it('injection via valeur de variable impossible (substitution texte brut)', () => {
    const hostile = { ...vars, 'client.name': '<img src=x onerror=alert(1)>' }
    const lines = htmlToPdfLines('<p>{{client.name}}</p>', hostile)
    const text = lines.map((l) => l.segments.map((s) => s.text).join('')).join('')
    expect(text).toContain('<img src=x onerror=alert(1)>') // reste du TEXTE (pas du HTML interprété)
    expect(text).not.toContain('<p>')
  })

  it('gras/italique → segments stylés', () => {
    const lines = htmlToPdfLines('<p><b>Cher</b> <i>client</i></p>', vars)
    const segs = lines.flatMap((l) => l.segments)
    expect(segs.some((s) => s.text === 'Cher' && s.bold)).toBe(true)
    expect(segs.some((s) => s.text === 'client' && s.italic)).toBe(true)
  })

  it('maxLines paramétrable (notes riches 40) — historique en-têtes reste 12', () => {
    const many = Array.from({ length: 20 }, (_, i) => `<p>Ligne ${i + 1}</p>`).join('')
    expect(htmlToPdfLines(many, vars).length).toBe(12)
    expect(htmlToPdfLines(many, vars, { maxLines: 40 }).length).toBe(20)
  })
})

describe('8E — CRUD TextTemplate', () => {
  it('crée un template : contenu sanitizé AVANT stockage + audit TEXT_TEMPLATE_CREATED', async () => {
    const tpl = await createTextTemplate({ name: 'CGV standard', category: 'CGV', content: '<p>Conditions</p><script>alert(1)</script>', isDefault: true }, ACTOR)
    expect(tpl.category).toBe('CGV')
    expect(tpl.content).toContain('<p>Conditions</p>')
    expect(tpl.content).not.toContain('<script')
    expect(tpl.isDefault).toBe(true)
    const audit = await db.auditLog.findFirst({ where: { action: 'TEXT_TEMPLATE_CREATED', entityId: tpl.id } })
    expect(audit).not.toBeNull()
  })

  it('catégorie hors 5 fixes → 400 CATEGORY_INVALID (interdit 8E)', async () => {
    await expect(createTextTemplate({ name: 'X', category: 'PROMO', content: 'ok' }, ACTOR)).rejects.toSatisfy(
      (e: HttpError) => e.status === 400 && e.code === 'CATEGORY_INVALID',
    )
  })

  it('isDefault unique par catégorie : le nouveau défaut rétrograde l\u2019ancien', async () => {
    const a = await createTextTemplate({ name: 'Paiement A', category: 'PAYMENT_TERMS', content: '30 jours', isDefault: true }, ACTOR)
    const b = await createTextTemplate({ name: 'Paiement B', category: 'PAYMENT_TERMS', content: '15 jours', isDefault: true }, ACTOR)
    const reloadedA = await getTextTemplate(a.id)
    expect(reloadedA.isDefault).toBe(false)
    expect((await getTextTemplate(b.id)).isDefault).toBe(true)
    // catégories différentes → défauts indépendants
    const c = await createTextTemplate({ name: 'Livraison', category: 'DELIVERY', content: 'Kinchasa 48h', isDefault: true }, ACTOR)
    expect((await getTextTemplate(b.id)).isDefault).toBe(true)
    expect(c.isDefault).toBe(true)
  })

  it('liste par catégorie — filtre + défauts d\u2019abord', async () => {
    await createTextTemplate({ name: 'CGV 1', category: 'CGV', content: 'c1' }, ACTOR)
    const d = await createTextTemplate({ name: 'CGV défaut', category: 'CGV', content: 'c2', isDefault: true }, ACTOR)
    const cgv = await listTextTemplates('CGV')
    expect(cgv.length).toBe(2)
    expect(cgv[0].id).toBe(d.id)
    expect(cgv.every((t) => t.category === 'CGV')).toBe(true)
    const all = await listTextTemplates(null)
    expect(all.length).toBeGreaterThanOrEqual(2)
  })

  it('update re-sanitize le contenu', async () => {
    const tpl = await createTextTemplate({ name: 'Garantie', category: 'WARRANTY', content: '12 mois' }, ACTOR)
    const updated = await updateTextTemplate(tpl.id, { content: '<em>24 mois</em><iframe src="https://evil.example"></iframe>' }, ACTOR)
    expect(updated.content).toContain('<em>')
    expect(updated.content).not.toContain('iframe')
  })

  it('archive = soft-delete (archivedAt) + disparaît des listes + 404 sur get', async () => {
    const tpl = await createTextTemplate({ name: 'Legal', category: 'LEGAL', content: 'Mentions' }, ACTOR)
    await archiveTextTemplate(tpl.id, ACTOR)
    const row = await db.textTemplate.findUnique({ where: { id: tpl.id } })
    expect(row?.archivedAt).not.toBeNull()
    await expect(getTextTemplate(tpl.id)).rejects.toSatisfy((e: HttpError) => e.status === 404)
    expect((await listTextTemplates('LEGAL')).find((t) => t.id === tpl.id)).toBeUndefined()
  })
})

describe('8E — TextVersion (diff, TTL 10, restauration)', () => {
  const K = { entityType: 'QUOTE', entityId: 'quote-8e-1', field: 'notesPublic' }

  it('premier save → v1 ; contenu identique → null ; contenu différent → v2', async () => {
    expect(await recordTextVersion({ ...K, content: '<p>A</p>', createdBy: ACTOR.sub })).toMatchObject({ version: 1 })
    expect(await recordTextVersion({ ...K, content: '<p>A</p>', createdBy: ACTOR.sub })).toBeNull()
    expect(await recordTextVersion({ ...K, content: '<p>B</p>', createdBy: ACTOR.sub })).toMatchObject({ version: 2 })
    const versions = await listTextVersions(K.entityType, K.entityId, K.field)
    expect(versions.map((v) => v.version)).toEqual([2, 1])
  })

  it('TTL 10 : au-delà, les plus anciennes sont purgées', async () => {
    // Créations DIRECTES (recordTextVersion s'auto-purge à chaque écriture —
    // ici on teste le comportement du purgeur cron sur un backlog existant)
    await db.textVersion.createMany({
      data: Array.from({ length: 14 }, (_, i) => ({
        entityType: 'QUOTE', entityId: 'quote-8e-1', field: 'notesPublic',
        content: `<p>v${i + 1}</p>`, version: i + 1, createdBy: ACTOR.sub,
      })),
    })
    const deleted = await purgeOldTextVersions()
    expect(deleted).toBe(4)
    const versions = await listTextVersions(K.entityType, K.entityId, K.field)
    expect(versions.length).toBe(TEXT_VERSION_TTL)
    expect(versions[0].version).toBe(14)
    expect(versions[versions.length - 1].version).toBe(5) // v1..v4 purgées
    // idempotent
    expect(await purgeOldTextVersions()).toBe(0)
  })

  it('les clés distinctes (entityId/field) ont des numérotations indépendantes', async () => {
    await recordTextVersion({ ...K, content: 'a', createdBy: ACTOR.sub })
    await recordTextVersion({ entityType: 'ORDER', entityId: 'order-8e-1', field: 'notesPublic', content: 'o1', createdBy: ACTOR.sub })
    await recordTextVersion({ entityType: 'ORDER', entityId: 'order-8e-1', field: 'notesInternal', content: 'o2', createdBy: ACTOR.sub })
    const all = await listTextVersions('ORDER', 'order-8e-1')
    expect(all.every((v) => v.version === 1)).toBe(true)
  })

  it('restore crée une NOUVELLE version (jamais de réécriture) + audit TEXT_VERSION_RESTORED', async () => {
    await recordTextVersion({ ...K, content: '<p>V1</p>', createdBy: ACTOR.sub })
    await recordTextVersion({ ...K, content: '<p>V2</p>', createdBy: ACTOR.sub })
    await recordTextVersion({ ...K, content: '<p>V3</p>', createdBy: ACTOR.sub })
    const restored = await restoreTextVersion(K.entityType, K.entityId, K.field, 1, ACTOR)
    expect(restored.content).toBe('<p>V1</p>')
    expect(restored.newVersion).toBe(4) // restauration = nouvelle version
    const versions = await listTextVersions(K.entityType, K.entityId, K.field)
    expect(versions.map((v) => v.version)).toEqual([4, 3, 2, 1])
    expect(versions[0].content).toBe('<p>V1</p>')
    const audit = await db.auditLog.findFirst({ where: { action: 'TEXT_VERSION_RESTORED' } })
    expect(audit).not.toBeNull()
  })

  it('entityType/field invalides → 400 ; version inconnue → 404', async () => {
    await expect(recordTextVersion({ entityType: 'GIFT', entityId: 'x', field: 'notesPublic', content: 'a', createdBy: ACTOR.sub })).rejects.toSatisfy(
      (e: HttpError) => e.status === 400,
    )
    await expect(listTextVersions('QUOTE', 'x', 'nope')).rejects.toSatisfy((e: HttpError) => e.status === 400)
    await expect(restoreTextVersion('QUOTE', 'x', 'notesPublic', 99, ACTOR)).rejects.toSatisfy((e: HttpError) => e.status === 404)
  })

  it('purgeOldTextVersions supprime au-delà du TTL (idempotent)', async () => {
    await db.textVersion.createMany({
      data: Array.from({ length: 14 }, (_, i) => ({
        entityType: 'CLIENT_NOTE', entityId: 'note-8e-1', field: 'content',
        content: `c${i + 1}`, version: i + 1, createdBy: ACTOR.sub,
      })),
    })
    const deleted = await purgeOldTextVersions()
    expect(deleted).toBeGreaterThanOrEqual(4)
    const remaining = await listTextVersions('CLIENT_NOTE', 'note-8e-1', 'content')
    expect(remaining.length).toBe(TEXT_VERSION_TTL)
    // idempotent
    expect(await purgeOldTextVersions()).toBe(0)
  })
})

describe('8E — rendu PDF notes publiques avec variables', () => {
  const baseDoc = {
    number: 'DEV-2026-0801',
    status: 'SENT',
    currency: 'USD',
    lines: [{ description: 'Fret express', quantity: 1, unitPrice: 500, total: 500 }],
    subtotal: 500,
    taxAmount: 0,
    total: 500,
    expiresAt: new Date('2026-12-31'),
    issuedOn: new Date('2026-06-15'),
    client: { name: 'Import SARL', address: '12 av. Commerce', city: 'Kinshasa', country: 'RDC' },
  }

  it('notes HTML avec {{client.name}} → PDF rendu, variable résolue au nom du client', async () => {
    const buf = await renderQuotePdf({
      ...baseDoc,
      notesPublic: '<p>Merci <b>{{client.name}}</b> pour votre confiance.</p>',
    })
    expect(buf.byteLength).toBeGreaterThan(500)
    const text = pdfText(buf)
    expect(text).toContain('Import SARL')
    expect(text).not.toContain('{{client.name}}')
  })

  it('notes HTML avec variable inconnue → rendu vide (pas de moustache dans le PDF)', async () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const buf = await renderQuotePdf({ ...baseDoc, notesPublic: '<p>Pour info : {{vars.mystere}}.</p>' })
      const text = pdfText(buf)
      expect(text).not.toContain('{{vars.mystere}}')
      expect(spy).toHaveBeenCalledWith('[VARIABLE_UNKNOWN]', 'vars.mystere')
    } finally {
      spy.mockRestore()
    }
  })

  it('notes texte brut historique → rendu inchangé (non-régression)', async () => {
    const buf = await renderQuotePdf({ ...baseDoc, notesPublic: 'Valable 30 jours. Livraison Kinshasa.' })
    const text = pdfText(buf)
    expect(text).toContain('Valable 30 jours. Livraison Kinshasa.')
  })

  it('notes HTML injecté avec <script> → strippé au rendu (ceinture PDF)', async () => {
    const buf = await renderQuotePdf({ ...baseDoc, notesPublic: '<p>Info</p><script>alert("xss")</script>' })
    const text = pdfText(buf)
    expect(text).not.toContain('alert')
    expect(text).toContain('Info')
  })

  it('sans notes → rendu identique (branches falsy)', async () => {
    const buf = await renderQuotePdf({ ...baseDoc, notesPublic: null })
    expect(new TextDecoder().decode(buf.slice(0, 5))).toBe('%PDF-')
  })
})

describe('8E — catégories fixes (D-P8E-3)', () => {
  it('exactement 5 catégories, aucune extensible', () => {
    expect(TEXT_TEMPLATE_CATEGORIES).toEqual(['CGV', 'PAYMENT_TERMS', 'DELIVERY', 'WARRANTY', 'LEGAL'])
    expect(TEXT_TEMPLATE_CATEGORIES.length).toBe(5)
  })
})
