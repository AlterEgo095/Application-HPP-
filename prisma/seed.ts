/**
 * Seed HPP Platform — Phase 1 (D2 : 1 ADMIN + 1 COMMERCIAL + 1 OPERATIONS)
 * + import one-shot D23 des QuoteRequest legacy (source=QR_MIGRATION)
 * + client de démonstration ACTIVE pour vérification end-to-end.
 * Exécution : DATABASE_URL=file:... bunx tsx prisma/seed.ts (ou bun run prisma/seed.ts)
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { readFileSync } from 'fs'

const db = new PrismaClient()

const STAFF = [
  {
    name: 'Direction HPP',
    email: 'admin@hpph.net',
    role: 'ADMIN',
    password: process.env.SEED_ADMIN_PASSWORD ?? 'HppAdmin2026!',
  },
  {
    name: 'Commercial HPP',
    email: 'commercial@hpph.net',
    role: 'COMMERCIAL',
    password: process.env.SEED_COMMERCIAL_PASSWORD ?? 'HppCommercial2026!',
  },
  {
    name: 'Operations HPP',
    email: 'operations@hpph.net',
    role: 'OPERATIONS',
    password: process.env.SEED_OPERATIONS_PASSWORD ?? 'HppOperations2026!',
  },
]

async function seedLegacyQuoteRequests() {
  // Import idempotent des QuoteRequest legacy QR (D23-A)
  try {
    const raw = readFileSync(process.env.QR_EXPORT_PATH ?? '/opt/HPP-APP/docs/quoterequest_export.json', 'utf8')
    const rows: Record<string, unknown>[] = JSON.parse(raw)
    for (const r of rows) {
      const createdAt = new Date(Number(r.createdAt ?? Date.now()))
      await db.quoteRequest.upsert({
        where: { reference: String(r.reference) },
        update: { source: 'QR_MIGRATION' },
        create: {
          reference: String(r.reference),
          name: String(r.name ?? r.contact ?? 'Client QR'),
          contact: String(r.contact ?? ''),
          email: r.email ? String(r.email) : null,
          service: String(r.service ?? 'Non précisé'),
          origin: r.origin ? String(r.origin) : null,
          destination: r.destination ? String(r.destination) : null,
          message: r.message ? String(r.message) : null,
          consent: Boolean(r.consent),
          source: 'QR_MIGRATION',
          status: 'NEW',
          createdAt,
        },
      })
      console.log('D23 import:', r.reference)
    }
  } catch (e) {
    console.log('D23: pas de fichier export local — ignoré (ok en dev, présent en prod)')
  }
}

async function main() {
  // --- Staff (D2) ---
  for (const s of STAFF) {
    const passwordHash = await bcrypt.hash(s.password, 10)
    await db.user.upsert({
      where: { email: s.email },
      update: { passwordHash, name: s.name, role: s.role, isActive: true },
      create: { email: s.email, passwordHash, name: s.name, role: s.role },
    })
    console.log('staff:', s.email, '/', s.role)
  }

  // --- Client de démonstration (vérification portail) ---
  const demoEmail = 'demo.client@hpph.net'
  const demoClient = await db.client.upsert({
    where: { email: demoEmail },
    update: { status: 'ACTIVE' },
    create: {
      name: 'Jean Mukendi (démo)',
      email: demoEmail,
      phone: '+243 810 000 000',
      company: 'Mukendi Trading',
      city: 'Kinshasa',
      country: 'RDC',
      status: 'ACTIVE',
      source: 'STAFF',
    },
  })
  const demoHash = await bcrypt.hash('HppDemo2026!', 10)
  await db.user.upsert({
    where: { email: demoEmail },
    update: { passwordHash: demoHash },
    create: { email: demoEmail, passwordHash: demoHash, name: demoClient.name, role: 'CLIENT', clientId: demoClient.id },
  })
  // Une expédition de démo pour vérifier le parcours portail
  const existing = await db.shipment.findFirst({ where: { number: 'EXP-2026-0001' } })
  if (!existing) {
    await db.shipment.create({
      data: {
        number: 'EXP-2026-0001',
        trackingId: 'TRK-HPP-DEMO01',
        clientId: demoClient.id,
        origin: 'Guangzhou, Chine',
        destination: 'Kinshasa, RDC',
        mode: 'SEA',
        status: 'IN_TRANSIT',
        events: { create: [{ status: 'COLLECTED', note: 'Marchandise enlevée chez le fournisseur' }, { status: 'IN_TRANSIT', note: 'Départ du port de Guangzhou' }] },
      },
    })
    console.log('démo: EXP-2026-0001 créée')
  }

  // --- Compteurs de séquence (redémarrage à 1) ---
  for (const t of ['DEV', 'CMD', 'EXP', 'FAC', 'REC', 'QRC']) {
    await db.sequenceCounter.upsert({ where: { type_year: { type: t, year: 2026 } }, update: {}, create: { type: t, year: 2026, current: 0 } })
  }

  // --- Phase 7.5 : configuration entreprise (GAP-ADMIN-3, B-7) ---
  // Les valeurs sensibles (NIF/RCCM/CGV/adresse/paiements) restent VIDES tant que la
  // direction ne les a pas fournies : l'ADMIN les saisit dans /gestion/more/settings.
  const COMPANY_CONFIGS: {
    key: string; value: string; type: string; category: string; label: string
    description?: string; required?: boolean; enumValues?: string[]; validation?: string
  }[] = [
    // COMPANY
    { key: 'company_name', value: 'HPP Import-Export', type: 'STRING', category: 'COMPANY', label: 'Nom commercial', required: true },
    { key: 'company_legal_name', value: '', type: 'STRING', category: 'COMPANY', label: 'Raison sociale', description: 'Ex : Haut-Parallèle Productions SARL (à confirmer par la direction)', required: true },
    { key: 'company_email', value: 'contact@hpph.net', type: 'STRING', category: 'COMPANY', label: 'Email officiel', required: true },
    { key: 'company_phone', value: '+243 813 365 787', type: 'STRING', category: 'COMPANY', label: 'Téléphone', required: true },
    { key: 'company_address', value: '', type: 'TEXT', category: 'COMPANY', label: 'Adresse complète', description: 'Adresse physique complète du siège (Limete, Kinshasa)', required: true },
    { key: 'company_website', value: 'hpph.net', type: 'STRING', category: 'COMPANY', label: 'Site web' },
    // LEGAL (B-7 : à saisir par l'ADMIN une fois les documents réels reçus)
    { key: 'nif', value: '', type: 'STRING', category: 'LEGAL', label: 'NIF', description: 'Numéro d\u2019Identification Fiscale (format RDC)', required: true, validation: '^[A-Za-z0-9\\-/\\s]{5,40}$' },
    { key: 'rccm', value: '', type: 'STRING', category: 'LEGAL', label: 'RCCM', description: 'Registre du Commerce et du Crédit Mobilier (format RDC)', required: true, validation: '^[A-Za-z0-9\\-/\\s]{5,60}$' },
    { key: 'cgv', value: 'Validité : sous réserve de disponibilité. Paiement : selon modalités indiquées sur la facture. Les marchandises importées restent la propriété de HPP jusqu\u2019au paiement intégral (réserve de propriété). Litiges : compétence des tribunaux de Kinshasa.', type: 'TEXT', category: 'LEGAL', label: 'Conditions générales de vente', required: true },
    { key: 'cgv_version', value: '1.0', type: 'STRING', category: 'LEGAL', label: 'Version CGV', required: true },
    // PAYMENT
    { key: 'mpesa_number', value: '', type: 'STRING', category: 'PAYMENT', label: 'Numéro M-Pesa', required: true },
    { key: 'orange_number', value: '', type: 'STRING', category: 'PAYMENT', label: 'Numéro Orange Money', required: true },
    { key: 'airtel_number', value: '', type: 'STRING', category: 'PAYMENT', label: 'Numéro Airtel Money', required: true },
    { key: 'bank_account', value: '', type: 'TEXT', category: 'PAYMENT', label: 'Compte bancaire', description: 'IBAN / numéro de compte pour virements', required: true },
    { key: 'default_currency', value: 'USD', type: 'ENUM', category: 'PAYMENT', label: 'Devise par défaut', required: true, enumValues: ['USD', 'CDF'] },
    { key: 'exchange_rate_cdf', value: '2800', type: 'NUMBER', category: 'PAYMENT', label: 'Taux indicatif USD → CDF', required: true },
    // BRANDING
    { key: 'logo_url', value: '', type: 'STRING', category: 'BRANDING', label: 'URL du logo' },
    { key: 'primary_color', value: '#0B5FFF', type: 'STRING', category: 'BRANDING', label: 'Couleur principale', validation: '^#[0-9A-Fa-f]{6}$' },
    // SYSTEM
    { key: 'quote_validity_days', value: '30', type: 'NUMBER', category: 'SYSTEM', label: 'Validité des devis (jours)', required: true },
    { key: 'invoice_due_days', value: '15', type: 'NUMBER', category: 'SYSTEM', label: 'Délai de paiement des factures (jours)', required: true },
    { key: 'rate_limit_login', value: '5', type: 'NUMBER', category: 'SYSTEM', label: 'Rate limit login (tentatives/min)', required: true },
  ]
  for (const c of COMPANY_CONFIGS) {
    await db.companyConfig.upsert({
      where: { key: c.key },
      update: { type: c.type, category: c.category, label: c.label, description: c.description, required: c.required ?? false, enumValues: c.enumValues ? JSON.stringify(c.enumValues) : null, validation: c.validation },
      // update ne touche PAS value : l'ADMIN peut avoir déjà saisi les vraies données
      create: { ...c, enumValues: c.enumValues ? JSON.stringify(c.enumValues) : null, required: c.required ?? false },
    })
  }
  console.log('settings: ', COMPANY_CONFIGS.length, 'configs entreprise prêtes (NIF/RCCM/paiements à saisir par l\u2019ADMIN)')

  await seedLegacyQuoteRequests()
  console.log('SEED OK')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
