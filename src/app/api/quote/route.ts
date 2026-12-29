/**
 * API : POST /api/quote  — Demande de devis
 * Stockage PERSISTANT et ACID via Prisma + SQLite (db/custom.db).
 * - Validation stricte côté serveur (zod), y compris format e-mail.
 * - Anti-spam : honeypot silencieux (réussite factice) + limitation de débit (5 / 10 min / IP).
 * - Référence unique HPP-<année>-<id> (issue de l'auto-incrément SQLite, donc unique).
 * - Confirmation renvoyée UNIQUEMENT après écriture effectivement validée en base.
 *
 * Persistance : la base SQLite survit aux redémarrages et redéploiements (fichier db/custom.db).
 * Concurrence : Prisma/SQLite gère les écritures de manière atomique (pas de race condition).
 *
 * Dépendance à configurer (documentée, non bloquante) :
 * - Notification e-mail : service SMTP / transactionnel. Les demandes sont stockées même sans SMTP.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';

export const runtime = 'nodejs';
// Pas de cache sur cette route : chaque demande doit être traitée à neuf.
export const dynamic = 'force-dynamic';

const services = [
  'import-export', 'achat-appro', 'sourcing', 'fret-aerien', 'fret-maritime',
  'groupage', 'expedition-colis', 'dedouanement', 'vehicules', 'voyages-affaires', 'autre',
];

const quoteSchema = z.object({
  name: z.string().trim().min(2, 'Le nom est requis (2 caractères minimum).').max(120),
  contact: z.string().trim().min(5, 'Un téléphone ou WhatsApp est requis.').max(60),
  email: z.string().trim().max(120).email('Adresse e-mail invalide.').or(z.literal('')).optional(),
  service: z.enum(services as [string, ...string[]]),
  origin: z.string().trim().max(120).optional().or(z.literal('')),
  destination: z.string().trim().max(120).optional().or(z.literal('')),
  message: z.string().trim().max(2000, 'La description est trop longue (2000 caractères max).').optional().or(z.literal('')),
  consent: z.literal(true, { message: 'Le consentement à la politique de confidentialité est requis.' }),
  company_website: z.string().max(200).optional().or(z.literal('')), // honeypot
});

// limitation de débit basique en mémoire (par IP, 5 demandes / 10 min)
const RATE_LIMIT = new Map<string, { count: number; first: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;

function rateLimited(ip: string | null): boolean {
  if (!ip) return false;
  const now = Date.now();
  const entry = RATE_LIMIT.get(ip);
  if (!entry || now - entry.first > WINDOW_MS) {
    RATE_LIMIT.set(ip, { count: 1, first: now });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_PER_WINDOW;
}

function clientIp(req: NextRequest): string | null {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return null;
}

function makeReference(year: number, id: number): string {
  return `HPP-${year}-${String(id).padStart(4, '0')}`;
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Requête invalide (JSON attendu).' }, { status: 400 });
  }

  const parsed = quoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Données invalides.', issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Honeypot anti-spam : réussite factice silencieuse (le bot pense avoir réussi)
  if (parsed.data.company_website && parsed.data.company_website.length > 0) {
    const fakeYear = new Date().getFullYear();
    return NextResponse.json({
      ok: true,
      accepted: true,
      reference: `HPP-${fakeYear}-0000`,
      message: 'Votre demande a bien été reçue. Notre équipe reviendra vers vous dans les meilleurs délais.',
    });
  }

  const ip = clientIp(req);
  const userAgent = req.headers.get('user-agent') ?? null;
  if (rateLimited(ip)) {
    return NextResponse.json(
      { ok: false, error: 'Trop de demandes envoyées. Merci de réessayer plus tard.' },
      { status: 429 }
    );
  }

  const year = new Date().getFullYear();
  const f = parsed.data;

  try {
    // Transaction : insertion + calcul de la référence depuis l'auto-incrément (unique)
    const reference = await db.$transaction(async (tx) => {
      const created = await tx.quoteRequest.create({
        data: {
          reference: 'PENDING',
          name: f.name,
          contact: f.contact,
          email: f.email || null,
          service: f.service,
          origin: f.origin || null,
          destination: f.destination || null,
          message: f.message || null,
          consent: true,
          honeypot: f.company_website || null,
          ip,
          userAgent,
          status: 'new',
        },
      });
      const ref = makeReference(year, created.id);
      await tx.quoteRequest.update({ where: { id: created.id }, data: { reference: ref } });
      return ref;
    });

    return NextResponse.json({
      ok: true,
      accepted: true,
      reference,
      message: 'Votre demande a bien été reçue. Notre équipe reviendra vers vous dans les meilleurs délais.',
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Erreur lors de l’enregistrement de la demande. Merci de réessayer ou de nous contacter directement." },
      { status: 500 }
    );
  }
}

export async function GET() {
  // Aperçu d'état (sans exposer aucune donnée personnelle)
  const count = await db.quoteRequest.count();
  const byStatus = await db.quoteRequest.groupBy({
    by: ['status'],
    _count: { _all: true },
  });
  return NextResponse.json({ ok: true, count, byStatus });
}
