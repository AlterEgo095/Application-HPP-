/**
 * Phase 7.8 — coverage hpp-errors (errorResponse) + hpp-audit (writeAuditLog :
 * succès, méta non sérialisable → échec journalisé sans throw).
 * errorResponse : NextResponse JSON — testé directement (sans appel réseau).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { HttpError, errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

beforeAll(async () => {
  await cleanupDb()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('HttpError (Phase 7.8)', () => {
  it('message par défaut = code ; message custom conservé ; name HttpError', () => {
    const e1 = new HttpError(404, 'NOT_FOUND')
    expect(e1.status).toBe(404)
    expect(e1.code).toBe('NOT_FOUND')
    expect(e1.message).toBe('NOT_FOUND')
    expect(e1.name).toBe('HttpError')
    expect(e1).toBeInstanceOf(Error)

    const e2 = new HttpError(403, 'FORBIDDEN', 'Accès interdit pour ce rôle')
    expect(e2.message).toBe('Accès interdit pour ce rôle')
    expect(e2.details).toBeUndefined()
  })

  it('details optionnels transportés', () => {
    const e = new HttpError(409, 'PAYMENTS_ATTACHED', 'Paiements liés', { payments: ['REC-2026-0001'] })
    expect(e.details).toEqual({ payments: ['REC-2026-0001'] })
  })
})

describe('errorResponse (Phase 7.8)', () => {
  it('HttpError → JSON { error, message } + status HTTP', async () => {
    const res = errorResponse(new HttpError(400, 'LINE_INVALID', 'Ligne invalide'))
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: string; message: string }
    expect(body.error).toBe('LINE_INVALID')
    expect(body.message).toBe('Ligne invalide')
    expect((body as Record<string, unknown>).details).toBeUndefined()
  })

  it('HttpError avec details → details inclus', async () => {
    const res = errorResponse(new HttpError(409, 'PAYMENTS_ATTACHED', 'msg', { payments: ['p1'] }))
    expect(res.status).toBe(409)
    const body = (await res.json()) as { error: string; details: { payments: string[] } }
    expect(body.details).toEqual({ payments: ['p1'] })
  })

  it('erreur inattendue (Error générique) → 500 INTERNAL + console.error', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const res = errorResponse(new Error('boom'))
      expect(res.status).toBe(500)
      const body = (await res.json()) as { error: string; message: string }
      expect(body.error).toBe('INTERNAL')
      expect(body.message).toBe('Erreur interne')
      expect(spy).toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  it('valeur non-Error (string/null) → 500 INTERNAL', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(errorResponse('chaîne bizarre').status).toBe(500)
      expect(errorResponse(null).status).toBe(500)
      expect(errorResponse(undefined).status).toBe(500)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('writeAuditLog (Phase 7.8)', () => {
  it('écrit une ligne complète (actor, action, entity, meta JSON, ip)', async () => {
    const sfx = Date.now().toString(36)
    const user = await db.user.create({ data: { email: `audit-${sfx}@test.hpp`, passwordHash: 'x', name: 'Audit User', role: 'ADMIN' } })
    await writeAuditLog({
      actorId: user.id,
      actorRole: 'ADMIN',
      action: 'EXPORT_TEST',
      entity: 'Client',
      entityId: 'client-xyz',
      meta: { filters: { status: 'ACTIVE' }, rows: 12 },
      ip: '10.0.0.1',
    })
    const row = await db.auditLog.findFirst({ where: { action: 'EXPORT_TEST' }, orderBy: { createdAt: 'desc' } })
    expect(row).not.toBeNull()
    expect(row!.actorId).toBe(user.id)
    expect(row!.actorRole).toBe('ADMIN')
    expect(row!.entity).toBe('Client')
    expect(row!.entityId).toBe('client-xyz')
    expect(JSON.parse(row!.meta!)).toEqual({ filters: { status: 'ACTIVE' }, rows: 12 })
    expect(row!.ip).toBe('10.0.0.1')
  })

  it('entrée minimale sans meta ni ip → colonnes nulles', async () => {
    await writeAuditLog({ action: 'MINIMAL_TEST', entity: 'System' })
    const row = await db.auditLog.findFirst({ where: { action: 'MINIMAL_TEST' }, orderBy: { createdAt: 'desc' } })
    expect(row).not.toBeNull()
    expect(row!.meta).toBeNull()
    expect(row!.ip).toBeNull()
    expect(row!.actorId).toBeNull()
  })

  it('meta non sérialisable (référence circulaire) → échec journalisé, PAS de throw', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const circular: Record<string, unknown> = { ok: true }
      circular.self = circular
      await expect(writeAuditLog({ action: 'CIRCULAR_TEST', entity: 'X', meta: circular })).resolves.toBeUndefined()
      expect(spy).toHaveBeenCalled()
      const row = await db.auditLog.findFirst({ where: { action: 'CIRCULAR_TEST' } })
      expect(row).toBeNull() // rien écrit
    } finally {
      spy.mockRestore()
    }
  })
})
