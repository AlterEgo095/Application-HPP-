/**
 * API : POST /api/track  — Mesure d'audience et de conversion
 * Stockage persistant via Prisma + SQLite (db/custom.db) — écritures atomiques (pas de race).
 * - Ne collecte pas de données personnelles : événement + horodatage + session anonyme volatile.
 * - Liste blanche d'événements autorisés.
 * - Distingue les visites, les scans (source=qr) et les conversions commerciales.
 */
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_EVENTS = new Set([
  'qr_page_view', 'phone_click', 'whatsapp_click', 'email_click',
  'service_view', 'destination_click', 'social_click', 'brochure_download',
  'vcard_download', 'quote_start', 'quote_submit_success', 'quote_submit_error',
  'cta_devis', 'cta_contact',
]);

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const b = (body || {}) as Record<string, unknown>;
  const event = typeof b.event === 'string' ? b.event : '';
  if (!ALLOWED_EVENTS.has(event)) {
    return NextResponse.json({ ok: false, error: 'Événement inconnu.' }, { status: 400 });
  }

  const source = typeof b.source === 'string' ? b.source : null;
  const target = typeof b.target === 'string' ? b.target : null;
  const sid = typeof b.sid === 'string' ? b.sid : null;
  const ts = typeof b.ts === 'number' ? b.ts : Date.now();
  let meta: string | null = null;
  if (b.meta && typeof b.meta === 'object') {
    try { meta = JSON.stringify(b.meta); } catch { meta = null; }
  }

  try {
    await (db as unknown as { analyticsEvent: { create: (a: unknown) => Promise<unknown> } }).analyticsEvent.create({
      data: { event, source, target, sid, meta, ts: BigInt(ts) },
    });
    return NextResponse.json({ ok: true, stored: true });
  } catch {
    // la mesure ne doit pas perturber l'UX : on renvoie ok même en cas d'échec de stockage
    return NextResponse.json({ ok: true, stored: false });
  }
}

export async function GET() {
  // agrégats utiles (sans données personnelles) — dégrade proprement si la
  // table AnalyticsEvent n'existe pas encore (schéma prod sans analytics).
  const anyDb = db as unknown as {
    analyticsEvent?: {
      count: () => Promise<number>
      groupBy: (a: unknown) => Promise<Array<Record<string, unknown>>>
    }
  }
  if (!anyDb.analyticsEvent) {
    return NextResponse.json({ total: 0, byEvent: {}, bySource: {} })
  }
  const total = await anyDb.analyticsEvent.count();
  const byEventRows = (await anyDb.analyticsEvent.groupBy({ by: ['event'], _count: { _all: true } })) as Array<{ event: string; _count: { _all: number } }>;
  const bySourceRows = (await anyDb.analyticsEvent.groupBy({ by: ['source'], _count: { _all: true } })) as Array<{ source: string; _count: { _all: number } }>;
  const byEvent: Record<string, number> = {};
  for (const r of byEventRows) byEvent[r.event] = r._count._all;
  const bySource: Record<string, number> = {};
  for (const r of bySourceRows) if (r.source) bySource[r.source] = r._count._all;
  return NextResponse.json({ ok: true, total, byEvent, bySource });
}
