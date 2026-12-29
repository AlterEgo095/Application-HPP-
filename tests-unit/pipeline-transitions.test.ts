/** Tests machine à états pipeline (Phase 2 §3.3) — 12 combinaisons. */
import { describe, it, expect } from 'vitest'
import { canTransition, validateTransition, PIPELINE_TRANSITIONS } from '@/lib/hpp-pipeline-transitions'

describe('hpp-pipeline-transitions', () => {
  it('NEW → TRIAGED autorisé', () => expect(canTransition('NEW', 'TRIAGED')).toBe(true))
  it('NEW → ARCHIVED autorisé', () => expect(canTransition('NEW', 'ARCHIVED')).toBe(true))
  it('NEW → CONVERTED interdit (doit passer par TRIAGED)', () => expect(canTransition('NEW', 'CONVERTED')).toBe(false))
  it('TRIAGED → CONVERTED autorisé', () => expect(canTransition('TRIAGED', 'CONVERTED')).toBe(true))
  it('TRIAGED → ARCHIVED autorisé', () => expect(canTransition('TRIAGED', 'ARCHIVED')).toBe(true))
  it('TRIAGED → NEW interdit (machine stricte Phase 2)', () => expect(canTransition('TRIAGED', 'NEW')).toBe(false))
  it('CONVERTED → ARCHIVED autorisé', () => expect(canTransition('CONVERTED', 'ARCHIVED')).toBe(true))
  it('CONVERTED → NEW/TRIAGED interdits', () => {
    expect(canTransition('CONVERTED', 'NEW')).toBe(false)
    expect(canTransition('CONVERTED', 'TRIAGED')).toBe(false)
  })
  it('ARCHIVED terminal : aucune transition', () => {
    expect(canTransition('ARCHIVED', 'NEW')).toBe(false)
    expect(canTransition('ARCHIVED', 'TRIAGED')).toBe(false)
    expect(canTransition('ARCHIVED', 'CONVERTED')).toBe(false)
    expect(canTransition('ARCHIVED', 'ARCHIVED')).toBe(false)
    expect(PIPELINE_TRANSITIONS.ARCHIVED).toHaveLength(0)
  })
  it('statuts inconnus refusés', () => {
    expect(canTransition('FOO', 'NEW')).toBe(false)
    expect(canTransition('NEW', 'BAR')).toBe(false)
  })
  it('validateTransition renvoie message clair pour transition invalide', () => {
    const r = validateTransition('NEW', 'CONVERTED')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toContain('NEW → CONVERTED non autorisée')
  })
  it('validateTransition renvoie ok pour transition valide', () => {
    expect(validateTransition('TRIAGED', 'CONVERTED').ok).toBe(true)
  })
})
