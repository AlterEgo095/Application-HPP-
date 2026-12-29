/**
 * Erreurs HTTP typées (Phase 3) — la réponse par défaut sur factures/paiements
 * est restrictive : toute mutation interdite → 403 (interdits 25-44).
 */
import { NextResponse } from 'next/server'

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
    public details?: Record<string, unknown>,
  ) {
    super(message ?? code)
    this.name = 'HttpError'
  }
}

/** Convertit une exception en réponse JSON (à utiliser dans les catch des routes). */
export function errorResponse(e: unknown): NextResponse {
  if (e instanceof HttpError) {
    return NextResponse.json(
      { error: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) },
      { status: e.status },
    )
  }
  console.error('[api] erreur inattendue', e)
  return NextResponse.json({ error: 'INTERNAL', message: 'Erreur interne' }, { status: 500 })
}
