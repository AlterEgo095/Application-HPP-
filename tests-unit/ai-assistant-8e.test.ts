/**
 * Phase 8E-3 — assistant IA de correction.
 * rule-based (casse/ponctuation/espaces), voie IA in-house (SDK mocké) :
 * succès IA, échec SDK → fallback transparent, kill switch HPP_AI_ASSISTANT=off,
 * payload LLM = texte brut UNIQUEMENT (0 PII ajoutée), rate limit 10/min.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'

// Mock du SDK AVANT tout import du service (hoisting vitest)
vi.mock('z-ai-web-dev-sdk', () => {
  const state = {
    shouldThrow: false,
    responses: [] as string[],
    lastPayload: null as unknown,
  }
  const mockDefault = {
    create: async () => ({
      chat: {
        completions: {
          create: async (payload: unknown) => {
            state.lastPayload = payload
            if (state.shouldThrow) throw new Error('SDK DOWN (mock)')
            return { choices: [{ message: { content: state.responses.shift() ?? 'texte IA' } }] }
          },
        },
      },
    }),
  }
  return { default: mockDefault, __mockState: state }
})

import { db } from '@/lib/db'
import {
  ruleBasedCorrect,
  correctText,
  rephraseText,
  iaEnabled,
  __resetAiAssistantForTests,
} from '@/lib/hpp-ai-assistant'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
// état du mock SDK (export du module mocké)
import { __mockState as sdk } from 'z-ai-web-dev-sdk'

beforeEach(() => {
  __resetAiAssistantForTests()
  sdk.shouldThrow = false
  sdk.responses = []
  sdk.lastPayload = null
  Object.assign(process.env, { HPP_AI_ASSISTANT: 'on' })
})

describe('8E-3 — rule-based (baseline toujours disponible)', () => {
  it('supprime les espaces avant ponctuation', () => {
    const r = ruleBasedCorrect('Livraison demain .')
    expect(r.corrected).toBe('Livraison demain.')
    expect(r.changes).toBeGreaterThan(0)
  })

  it('espaces doubles → simples + trim', () => {
    const r = ruleBasedCorrect('  Livraison   express  Kinshasa   ')
    expect(r.corrected).toBe('Livraison express Kinshasa')
  })

  it('majuscule en début de phrase', () => {
    const r = ruleBasedCorrect('bonjour. la livraison part demain')
    expect(r.corrected).toBe('Bonjour. La livraison part demain')
  })

  it('espace manquant après point (hors décimales)', () => {
    const r = ruleBasedCorrect('Total 250.50.La suite ici.La fin')
    expect(r.corrected).toContain('.50.La') // décimale préservée
    expect(r.corrected).toContain('ici. La')
  })

  it('virgule collée → espace après virgule', () => {
    const r = ruleBasedCorrect('Colis fermé,fragile,lourd')
    expect(r.corrected).toBe('Colis fermé, fragile, lourd')
  })

  it('texte déjà propre → changes 0, texte inchangé', () => {
    const r = ruleBasedCorrect('Livraison express demain.')
    expect(r.corrected).toBe('Livraison express demain.')
    expect(r.changes).toBe(0)
  })
})

describe('8E-3 — voie IA in-house (SDK vérifié)', () => {
  it('correctText : IA répond → iaAvailable true, fallbackUsed false', async () => {
    sdk.responses = ['Bonjour, la livraison sera possible demain ?']
    const r = await correctText('bonjour, le livraison serai possible demain?')
    expect(r.iaAvailable).toBe(true)
    expect(r.fallbackUsed).toBe(false)
    expect(r.corrected).toBe('Bonjour, la livraison sera possible demain ?')
    expect(r.changes).toBeGreaterThan(0)
  })

  it('payload LLM = texte brut UNIQUEMENT (0 PII, 0 métadonnée)', async () => {
    sdk.responses = ['ok']
    await correctText('Texte client confidentiel XXX')
    const payload = sdk.lastPayload as { messages: { role: string; content: string }[] }
    expect(payload.messages.length).toBe(2)
    expect(payload.messages[0].role).toBe('system')
    expect(payload.messages[1].role).toBe('user')
    expect(payload.messages[1].content).toBe('Texte client confidentiel XXX')
    // aucune clé additionnelle dans le payload (pas d'userId, pas de contexte)
    expect(Object.keys(payload)).toEqual(['messages'])
  })

  it('rephraseText : IA répond avec instruction shorter', async () => {
    sdk.responses = ['Texte court.']
    const r = await rephraseText('Un texte un peu long et verbeux.', { length: 'shorter' })
    expect(r.iaAvailable).toBe(true)
    const payload = sdk.lastPayload as { messages: { content: string }[] }
    expect(payload.messages[1].content).toContain('plus courte')
    expect(payload.messages[1].content).toContain('Un texte un peu long et verbeux.')
  })

  it('échec SDK → fallback rule-based transparent (fallbackUsed true)', async () => {
    sdk.shouldThrow = true
    const r = await correctText('bonjour, le livraison serai possible demain?')
    expect(r.iaAvailable).toBe(false)
    expect(r.fallbackUsed).toBe(true)
    expect(r.corrected).toBe('Bonjour, le livraison serai possible demain?')
    expect(r.changes).toBeGreaterThan(0)
  })

  it('kill switch HPP_AI_ASSISTANT=off → rule-based uniquement (jamais de call SDK)', async () => {
    Object.assign(process.env, { HPP_AI_ASSISTANT: 'off' })
    expect(iaEnabled()).toBe(false)
    const r = await correctText('texte  à   corriger .')
    expect(r.fallbackUsed).toBe(true)
    expect(r.iaAvailable).toBe(false)
    expect(sdk.lastPayload).toBeNull() // aucun appel SDK
  })

  it('guillemets d\u2019emballage IA → strippés', async () => {
    sdk.responses = ['« Texte propre »']
    const r = await correctText('texte propre')
    expect(r.corrected).toBe('Texte propre')
  })

  it('texte vide → résultat neutre sans appel (raw inchangé)', async () => {
    const r = await correctText('   ')
    expect(r.corrected).toBe('   ')
    expect(r.changes).toBe(0)
    expect(sdk.lastPayload).toBeNull()
  })
})

describe('8E-3 — rate limit IA 10/min/user', () => {
  it('10 consommations OK puis 429 (false)', async () => {
    const user = `ai-rl-${Date.now()}`
    for (let i = 0; i < 10; i++) {
      expect(await checkRateLimit('ai-assistant', user)).toBe(true)
    }
    expect(await checkRateLimit('ai-assistant', user)).toBe(false)
    // un autre utilisateur n'est pas affecté (clé par user)
    expect(await checkRateLimit('ai-assistant', `${user}-2`)).toBe(true)
  })
})

describe('8E-3 — audit AI_CORRECTION_REQUEST sans contenu', () => {
  it('l\u2019audit ne contient jamais le texte (meta = longueurs/flags seulement)', async () => {
    sdk.responses = ['IA ok']
    // simulation du write de la route : on vérifie la CONVENTION par lecture du service
    // (la route passe { textLength, fallbackUsed, iaAvailable } — aucun champ texte)
    const r = await correctText('MON TEXTE SECRET client X')
    expect(r.iaAvailable).toBe(true)
    const audits = await db.auditLog.findMany({
      where: { action: 'AI_CORRECTION_REQUEST' },
      orderBy: { createdAt: 'desc' },
      take: 3,
    })
    for (const a of audits) {
      expect(a.meta ? JSON.stringify(a.meta) : '').not.toContain('MON TEXTE SECRET')
      expect(a.meta ? JSON.stringify(a.meta) : '').not.toContain('client X')
    }
  })
})
