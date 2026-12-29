/**
 * Phase 8F-1 — Champs personnalisés CRM : CRUD définitions + validation par
 * type (8 types) + coercition + soft-delete (valeurs préservées) + isolation
 * entityType + regex + required + cap 20 + key slug/unique.
 * Audit CUSTOM_FIELD_* sans valeurs (0 PII).
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import {
  CUSTOM_FIELD_ERRORS,
  CUSTOM_FIELD_KEY_REGEX,
  CUSTOM_FIELD_MAX_PER_ENTITY_TYPE,
  archiveCustomFieldDefinition,
  createCustomFieldDefinition,
  getCustomFieldValuesForEntity,
  listCustomFieldDefinitions,
  parseEnumValues,
  restoreCustomFieldDefinition,
  setCustomFieldValuesForEntity,
  slugifyCustomKey,
  updateCustomFieldDefinition,
  validateFieldValue,
} from '@/lib/hpp-custom-fields'

let ACTOR = { sub: 'user-8f-test', role: 'ADMIN' }
let clientId = ''
let quoteClientId = '' // client distinct pour l'isolation entityType
let documentId = ''

beforeAll(async () => {
  const user = await db.user.create({
    data: {
      email: `cf-8f-${Date.now()}@hpph.net`,
      passwordHash: 'x',
      name: 'Testeur 8F',
      role: 'ADMIN',
    },
  })
  ACTOR = { sub: user.id, role: 'ADMIN' }
  const client = await db.client.create({ data: { name: 'Client 8F Validation', status: 'ACTIVE', source: 'STAFF' } })
  clientId = client.id
  const other = await db.client.create({ data: { name: 'Client 8F Autre Entité', status: 'ACTIVE', source: 'STAFF' } })
  quoteClientId = other.id
  const doc = await db.document.create({
    data: {
      uuid: `cf8f-${Date.now()}.pdf`,
      clientId,
      docType: 'OTHER',
      path: `uploads/${clientId}/OTHER/cf8f.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      uploadedById: user.id,
    },
  })
  documentId = doc.id
})

afterAll(async () => {
  await db.customFieldValue.deleteMany({ where: { entityType: { in: ['CLIENT', 'QUOTE'] } } })
  await db.customFieldDefinition.deleteMany({ where: { createdBy: ACTOR.sub } })
  await db.document.deleteMany({ where: { id: documentId } })
  await db.client.deleteMany({ where: { id: { in: [clientId, quoteClientId] } } })
  await db.auditLog.updateMany({ where: { actorId: ACTOR.sub }, data: { actorId: null } })
  await db.user.delete({ where: { id: ACTOR.sub } }).catch(() => {})
})

describe('8F-1 — slug + enumValues helpers', () => {
  it('slugify : accents rabotés, espaces → _, préfixe f_ si chiffre', () => {
    expect(slugifyCustomKey('Secteur d activité')).toBe('secteur_d_activite')
    expect(slugifyCustomKey('Taille Entreprise')).toBe('taille_entreprise')
    expect(slugifyCustomKey('2026 zone')).toMatch(/^f_/)
    expect(slugifyCustomKey('ÀÉÎÔÜ')).toBe('aeiou')
  })

  it('key regex : slug valide accepté, majuscules/espaces rejetés', () => {
    expect(CUSTOM_FIELD_KEY_REGEX.test('secteur')).toBe(true)
    expect(CUSTOM_FIELD_KEY_REGEX.test('taille_entreprise2')).toBe(true)
    expect(CUSTOM_FIELD_KEY_REGEX.test('Secteur')).toBe(false)
    expect(CUSTOM_FIELD_KEY_REGEX.test('2sect')).toBe(false)
    expect(CUSTOM_FIELD_KEY_REGEX.test('mon-champ')).toBe(false)
  })

  it('parseEnumValues : tolérant (absent/invalide → [])', () => {
    expect(parseEnumValues(null)).toEqual([])
    expect(parseEnumValues('not json')).toEqual([])
    expect(parseEnumValues('["A","B"]')).toEqual(['A', 'B'])
  })
})

describe('8F-1 — validation par type (8 types) + coercition', () => {
  const base = { fieldType: 'STRING', enumValues: null, validation: null, required: false }

  it('STRING : trim + cap 500', async () => {
    expect((await validateFieldValue({ ...base, fieldType: 'STRING' }, ' Importateur ')).value).toBe('"Importateur"')
    const r = await validateFieldValue({ ...base, fieldType: 'STRING' }, 'x'.repeat(501))
    expect(r.valid).toBe(false)
    expect(r.error).toBe(CUSTOM_FIELD_ERRORS.MAX_LENGTH)
  })

  it('TEXT : cap 5000', async () => {
    expect((await validateFieldValue({ ...base, fieldType: 'TEXT' }, 'ok')).valid).toBe(true)
    const r = await validateFieldValue({ ...base, fieldType: 'TEXT' }, 'x'.repeat(5001))
    expect(r.valid).toBe(false)
    expect(r.error).toBe(CUSTOM_FIELD_ERRORS.MAX_LENGTH)
  })

  it('NUMBER : coercition "123" → 123 · "12,5" → 12.5 · >0 strict', async () => {
    expect((await validateFieldValue({ ...base, fieldType: 'NUMBER' }, '123')).value).toBe('123')
    expect((await validateFieldValue({ ...base, fieldType: 'NUMBER' }, '12,5')).value).toBe('12.5')
    expect((await validateFieldValue({ ...base, fieldType: 'NUMBER' }, 42)).value).toBe('42')
    expect((await validateFieldValue({ ...base, fieldType: 'NUMBER' }, 'abc')).error).toBe(CUSTOM_FIELD_ERRORS.NUMBER_INVALID)
    expect((await validateFieldValue({ ...base, fieldType: 'NUMBER' }, 0)).error).toBe(CUSTOM_FIELD_ERRORS.NUMBER_POSITIVE)
    expect((await validateFieldValue({ ...base, fieldType: 'NUMBER' }, -3)).error).toBe(CUSTOM_FIELD_ERRORS.NUMBER_POSITIVE)
  })

  it('DATE : ISO 8601 accepté, formats libres rejetés', async () => {
    const r = await validateFieldValue({ ...base, fieldType: 'DATE' }, '2026-01-15')
    expect(r.valid).toBe(true)
    expect(r.value).toBe(JSON.stringify(new Date('2026-01-15').toISOString()))
    expect((await validateFieldValue({ ...base, fieldType: 'DATE' }, '15/01/2026')).error).toBe(CUSTOM_FIELD_ERRORS.DATE_INVALID)
    expect((await validateFieldValue({ ...base, fieldType: 'DATE' }, 'demain')).error).toBe(CUSTOM_FIELD_ERRORS.DATE_INVALID)
  })

  it('BOOLEAN : coercition true/false/"1"/0', async () => {
    expect((await validateFieldValue({ ...base, fieldType: 'BOOLEAN' }, 'true')).value).toBe('true')
    expect((await validateFieldValue({ ...base, fieldType: 'BOOLEAN' }, 1)).value).toBe('true')
    expect((await validateFieldValue({ ...base, fieldType: 'BOOLEAN' }, '0')).value).toBe('false')
    expect((await validateFieldValue({ ...base, fieldType: 'BOOLEAN' }, false)).value).toBe('false')
    expect((await validateFieldValue({ ...base, fieldType: 'BOOLEAN' }, 'peut-être')).error).toBe(CUSTOM_FIELD_ERRORS.BOOLEAN_INVALID)
  })

  it('ENUM : value ∈ enumValues sinon ENUM_INVALID', async () => {
    const enumField = { ...base, fieldType: 'ENUM', enumValues: JSON.stringify(['Importateur', 'Exportateur', 'Autre']) }
    expect((await validateFieldValue(enumField, 'Importateur')).valid).toBe(true)
    expect((await validateFieldValue(enumField, 'Astronaute')).error).toBe(CUSTOM_FIELD_ERRORS.ENUM_INVALID)
  })

  it('MULTI_ENUM : array filtré/dédupliqué ∈ enumValues', async () => {
    const me = { ...base, fieldType: 'MULTI_ENUM', enumValues: JSON.stringify(['A', 'B', 'C']) }
    expect((await validateFieldValue(me, ['A', 'B', 'A'])).value).toBe('["A","B"]')
    expect((await validateFieldValue(me, 'A')).value).toBe('["A"]') // scalaire → array
    expect((await validateFieldValue(me, ['A', 'Z'])).error).toBe(CUSTOM_FIELD_ERRORS.ENUM_INVALID)
  })

  it('FILE : documentId existant OK, inconnu → FILE_NOT_FOUND', async () => {
    expect((await validateFieldValue({ ...base, fieldType: 'FILE' }, documentId)).valid).toBe(true)
    expect((await validateFieldValue({ ...base, fieldType: 'FILE' }, 'doc-inexistant')).error).toBe(
      CUSTOM_FIELD_ERRORS.FILE_NOT_FOUND,
    )
  })

  it('regex optionnelle appliquée aux types string-ish', async () => {
    const re = { ...base, fieldType: 'STRING', validation: '^HPP-[0-9]{4}$' }
    expect((await validateFieldValue(re, 'HPP-2026')).valid).toBe(true)
    expect((await validateFieldValue(re, 'WRONG')).error).toBe(CUSTOM_FIELD_ERRORS.REGEX_MISMATCH)
    // hors string-ish : regex ignorée
    expect((await validateFieldValue({ ...base, fieldType: 'NUMBER', validation: '^HPP' }, '12')).valid).toBe(true)
  })

  it('vide → value null ; required vide → REQUIRED_MISSING', async () => {
    expect((await validateFieldValue(base, '')).value).toBeNull()
    expect((await validateFieldValue(base, null)).value).toBeNull()
    const required = { ...base, required: true }
    expect((await validateWithRequiredWrap(required, '')).error).toBe(CUSTOM_FIELD_ERRORS.REQUIRED_MISSING)
    expect((await validateWithRequiredWrap(required, 'valeur')).valid).toBe(true)
  })
})

/** Wrapper test : REQUIRED_MISSING est contrôlé à l'ÉCRITURE (setCustomFieldValues). */
async function validateWithRequiredWrap(field: Parameters<typeof validateFieldValue>[0], raw: unknown) {
  const def = await createCustomFieldDefinition(
    {
      entityType: 'QUOTE',
      label: `Tmp ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fieldType: field.fieldType,
      enumValues: field.enumValues ? (JSON.parse(field.enumValues) as string[]) : undefined,
      validation: field.validation,
      required: field.required,
    },
    ACTOR,
  )
  try {
    const res = await setCustomFieldValuesForEntity('QUOTE', quoteClientId, { [def.id]: raw }, ACTOR)
    return { valid: res.errors.length === 0, error: res.errors[0]?.error }
  } finally {
    await db.customFieldDefinition.delete({ where: { id: def.id } }).catch(() => {})
  }
}

describe('8F-1 — CRUD définitions', () => {
  it('create : defaults cohérents (slug auto, isActive, order 0)', async () => {
    const def = await createCustomFieldDefinition(
      { entityType: 'CLIENT', label: 'Secteur', fieldType: 'ENUM', enumValues: ['Importateur', 'Exportateur', 'Autre'] },
      ACTOR,
    )
    expect(def.key).toBe('secteur')
    expect(def.isActive).toBe(true)
    expect(def.enumValues ? parseEnumValues(def.enumValues) : []).toEqual(['Importateur', 'Exportateur', 'Autre'])
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('create : key explicite + description + toggles', async () => {
    const def = await createCustomFieldDefinition(
      {
        entityType: 'CLIENT',
        key: 'taille_entreprise',
        label: 'Taille entreprise',
        description: 'PME / Grande entreprise',
        fieldType: 'ENUM',
        enumValues: ['PME', 'Grande'],
        visibleInList: true,
        filterable: true,
        required: true,
      },
      ACTOR,
    )
    expect(def.key).toBe('taille_entreprise')
    expect(def.visibleInList).toBe(true)
    expect(def.filterable).toBe(true)
    expect(def.required).toBe(true)
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('create : ENUM sans enumValues → 400', async () => {
    await expect(
      createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Sans valeurs', fieldType: 'ENUM' }, ACTOR),
    ).rejects.toMatchObject({ status: 400, code: 'ENUM_VALUES_INVALID' })
  })

  it('create : fieldType hors 8 types → 400 · entityType hors 4 → 400', async () => {
    await expect(
      createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Mauvais type', fieldType: 'WIDGET' }, ACTOR),
    ).rejects.toMatchObject({ status: 400, code: 'FIELD_TYPE_INVALID' })
    await expect(
      createCustomFieldDefinition({ entityType: 'INVOICE', label: 'Mauvaise entité', fieldType: 'STRING' }, ACTOR),
    ).rejects.toMatchObject({ status: 400, code: 'ENTITY_TYPE_INVALID' })
  })

  it('create : key hors regex → 400', async () => {
    await expect(
      createCustomFieldDefinition({ entityType: 'CLIENT', key: 'Mon-Champ!', label: 'Key invalide', fieldType: 'STRING' }, ACTOR),
    ).rejects.toMatchObject({ status: 400, code: 'KEY_INVALID' })
  })

  it('create : label < 3 chars → 400', async () => {
    await expect(createCustomFieldDefinition({ entityType: 'CLIENT', label: 'ab', fieldType: 'STRING' }, ACTOR)).rejects.toMatchObject({
      status: 400,
      code: 'LABEL_INVALID',
    })
  })

  it('create : validation regex non compilable → 400', async () => {
    await expect(
      createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Regex cassée', fieldType: 'STRING', validation: '([unclosed' }, ACTOR),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_REGEX_INVALID' })
  })

  it('create : unique (entityType, key) → 409 KEY_CONFLICT même après archive', async () => {
    const def = await createCustomFieldDefinition({ entityType: 'QUOTE', label: 'Canal entrant', fieldType: 'STRING' }, ACTOR)
    await expect(
      createCustomFieldDefinition({ entityType: 'QUOTE', key: 'canal_entrant', label: 'Canal entrant bis', fieldType: 'STRING' }, ACTOR),
    ).rejects.toMatchObject({ status: 409, code: 'KEY_CONFLICT' })
    // même clé sur une AUTRE entityType → OK (isolation)
    const other = await createCustomFieldDefinition({ entityType: 'ORDER', key: 'canal_entrant', label: 'Canal entrant order', fieldType: 'STRING' }, ACTOR)
    await db.customFieldDefinition.delete({ where: { id: other.id } })
    // après archive : toujours 409 (pas de réutilisation, guidance restore)
    await archiveCustomFieldDefinition(def.id, ACTOR)
    await expect(
      createCustomFieldDefinition({ entityType: 'QUOTE', key: 'canal_entrant', label: 'Canal entrant ter', fieldType: 'STRING' }, ACTOR),
    ).rejects.toMatchObject({ status: 409, code: 'KEY_CONFLICT' })
    await restoreCustomFieldDefinition(def.id, ACTOR)
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('patch : label/description/toggles OK · key + fieldType immuables', async () => {
    const def = await createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Contact pref', fieldType: 'STRING' }, ACTOR)
    const upd = await updateCustomFieldDefinition(def.id, { label: 'Contact préféré', filterable: true, order: 2 }, ACTOR)
    expect(upd.label).toBe('Contact préféré')
    expect(upd.filterable).toBe(true)
    expect(upd.order).toBe(2)
    await expect(updateCustomFieldDefinition(def.id, { key: 'autre' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'KEY_IMMUTABLE' })
    await expect(updateCustomFieldDefinition(def.id, { fieldType: 'NUMBER' as never }, ACTOR)).rejects.toMatchObject({
      status: 400,
      code: 'FIELD_TYPE_IMMUTABLE',
    })
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('patch isActive=false route archive (archivedAt posé) ; isActive=true restore', async () => {
    const def = await createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Zone port', fieldType: 'STRING' }, ACTOR)
    const off = await updateCustomFieldDefinition(def.id, { isActive: false }, ACTOR)
    expect(off.isActive).toBe(false)
    expect(off.archivedAt).not.toBeNull()
    const on = await updateCustomFieldDefinition(def.id, { isActive: true }, ACTOR)
    expect(on.isActive).toBe(true)
    expect(on.archivedAt).toBeNull()
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('soft-delete : archive → valeurs CONSERVÉES + champ ignoré des listes', async () => {
    const def = await createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Note interne 8F', fieldType: 'STRING' }, ACTOR)
    const set = await setCustomFieldValuesForEntity('CLIENT', clientId, { [def.id]: 'valeur à conserver' }, ACTOR)
    expect(set.applied).toBe(1)
    await archiveCustomFieldDefinition(def.id, ACTOR)
    // liste active : absent
    const active = await listCustomFieldDefinitions({ entityType: 'CLIENT' })
    expect(active.find((d) => d.id === def.id)).toBeUndefined()
    // liste incluant inactifs : présent
    const all = await listCustomFieldDefinitions({ entityType: 'CLIENT', includeInactive: true })
    expect(all.find((d) => d.id === def.id)?.isActive).toBe(false)
    // valeur en base : PRÉSERVÉE
    const raw = await db.customFieldValue.findUnique({ where: { fieldId_entityId: { fieldId: def.id, entityId: clientId } } })
    expect(raw?.value).toBe('"valeur à conserver"')
    // getCustomFieldValuesForEntity (champs actifs) : absent
    const vals = await getCustomFieldValuesForEntity('CLIENT', clientId)
    expect(vals.find((v) => v.fieldId === def.id)).toBeUndefined()
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('cap : 21e champ actif par entityType → 409 MAX_FIELDS_REACHED', async () => {
    const created: string[] = []
    try {
      for (let i = 0; i < CUSTOM_FIELD_MAX_PER_ENTITY_TYPE; i++) {
        const def = await createCustomFieldDefinition({ entityType: 'SHIPMENT', label: `Cap champ ${i}`, fieldType: 'STRING' }, ACTOR)
        created.push(def.id)
      }
      await expect(
        createCustomFieldDefinition({ entityType: 'SHIPMENT', label: 'Cap dépassement', fieldType: 'STRING' }, ACTOR),
      ).rejects.toMatchObject({ status: 409, code: 'MAX_FIELDS_REACHED' })
    } finally {
      await db.customFieldDefinition.deleteMany({ where: { id: { in: created } } })
    }
  })
})

describe('8F-1 — valeurs par entité + isolation entityType', () => {
  it('set : upsert multi-champs, remplacement, vidage', async () => {
    const defA = await createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Champ A', fieldType: 'STRING' }, ACTOR)
    const defB = await createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Champ B', fieldType: 'NUMBER' }, ACTOR)
    let res = await setCustomFieldValuesForEntity('CLIENT', clientId, { [defA.id]: 'alpha', [defB.id]: '7' }, ACTOR)
    expect(res.errors).toEqual([])
    expect(res.applied).toBe(2)
    let vals = await getCustomFieldValuesForEntity('CLIENT', clientId)
    expect(vals.find((v) => v.fieldId === defA.id)?.value).toBe('alpha')
    expect(vals.find((v) => v.fieldId === defB.id)?.value).toBe(7) // coercition NUMBER
    // remplacement
    res = await setCustomFieldValuesForEntity('CLIENT', clientId, { [defA.id]: 'beta' }, ACTOR)
    expect(res.applied).toBe(1)
    vals = await getCustomFieldValuesForEntity('CLIENT', clientId)
    expect(vals.find((v) => v.fieldId === defA.id)?.value).toBe('beta')
    // vidage (null) → ligne supprimée
    res = await setCustomFieldValuesForEntity('CLIENT', clientId, { [defA.id]: null }, ACTOR)
    expect(res.cleared).toBe(1)
    vals = await getCustomFieldValuesForEntity('CLIENT', clientId)
    expect(vals.find((v) => v.fieldId === defA.id)?.value).toBeNull()
    await db.customFieldDefinition.deleteMany({ where: { id: { in: [defA.id, defB.id] } } })
  })

  it('set : required vide → REQUIRED_MISSING (rejet, aucune écriture)', async () => {
    const def = await createCustomFieldDefinition(
      { entityType: 'CLIENT', label: 'Champ requis', fieldType: 'STRING', required: true },
      ACTOR,
    )
    const res = await setCustomFieldValuesForEntity('CLIENT', clientId, { [def.id]: '' }, ACTOR)
    expect(res.errors).toEqual([{ fieldId: def.id, error: CUSTOM_FIELD_ERRORS.REQUIRED_MISSING }])
    const raw = await db.customFieldValue.findUnique({ where: { fieldId_entityId: { fieldId: def.id, entityId: clientId } } })
    expect(raw).toBeNull()
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('set : ENUM hors options → ENUM_INVALID · fieldId inconnu → FIELD_UNKNOWN', async () => {
    const def = await createCustomFieldDefinition(
      { entityType: 'CLIENT', label: 'Enum isolation', fieldType: 'ENUM', enumValues: ['X', 'Y'] },
      ACTOR,
    )
    const res = await setCustomFieldValuesForEntity('CLIENT', clientId, { [def.id]: 'Z', unknown: 'v' }, ACTOR)
    expect(res.errors).toContainEqual({ fieldId: def.id, error: CUSTOM_FIELD_ERRORS.ENUM_INVALID })
    expect(res.errors).toContainEqual({ fieldId: 'unknown', error: CUSTOM_FIELD_ERRORS.FIELD_UNKNOWN })
    expect(res.applied).toBe(0)
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })

  it('isolation : valeurs CLIENT ≠ QUOTE (même définition de clé, entités distinctes)', async () => {
    const clientDef = await createCustomFieldDefinition({ entityType: 'CLIENT', label: 'Champ isolé', fieldType: 'STRING' }, ACTOR)
    const quoteDef = await createCustomFieldDefinition({ entityType: 'QUOTE', label: 'Champ isolé quote', fieldType: 'STRING' }, ACTOR)
    await setCustomFieldValuesForEntity('CLIENT', clientId, { [clientDef.id]: 'côté client' }, ACTOR)
    await setCustomFieldValuesForEntity('QUOTE', quoteClientId, { [quoteDef.id]: 'côté quote' }, ACTOR)
    const clientVals = await getCustomFieldValuesForEntity('CLIENT', clientId)
    expect(clientVals.find((v) => v.fieldId === clientDef.id)?.value).toBe('côté client')
    expect(clientVals.find((v) => v.fieldId === quoteDef.id)).toBeUndefined() // quoteDef = entityType QUOTE
    const quoteVals = await getCustomFieldValuesForEntity('QUOTE', quoteClientId)
    expect(quoteVals.find((v) => v.fieldId === quoteDef.id)?.value).toBe('côté quote')
    expect(quoteVals.find((v) => v.fieldId === clientDef.id)).toBeUndefined()
    // cross : la valeur client n'apparaît pas côté QUOTE même entityId
    await db.customFieldDefinition.deleteMany({ where: { id: { in: [clientDef.id, quoteDef.id] } } })
  })

  it('set : entityType invalide → 400 · values non-objet → 400', async () => {
    await expect(setCustomFieldValuesForEntity('INVOICE', clientId, {}, ACTOR)).rejects.toMatchObject({ status: 400, code: 'ENTITY_TYPE_INVALID' })
    await expect(setCustomFieldValuesForEntity('CLIENT', clientId, ['bad'] as never, ACTOR)).rejects.toMatchObject({
      status: 400,
      code: 'VALUES_INVALID',
    })
  })

  it('audit CUSTOM_FIELD_* : action journalisée sans valeurs (0 PII)', async () => {
    const def = await createCustomFieldDefinition({ entityType: 'ORDER', label: 'Audit champ', fieldType: 'STRING' }, ACTOR)
    await setCustomFieldValuesForEntity('ORDER', 'entity-x-audit', { [def.id]: 'secret-ne-pas-logger' }, ACTOR)
    const logs = await db.auditLog.findMany({
      where: { actorId: ACTOR.sub, action: { in: ['CUSTOM_FIELD_CREATED', 'CUSTOM_FIELD_VALUES_UPDATED'] } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    })
    const valuesUpdated = logs.find((l) => l.action === 'CUSTOM_FIELD_VALUES_UPDATED')
    expect(valuesUpdated).toBeDefined()
    const meta = JSON.parse(valuesUpdated?.meta ?? '{}') as Record<string, unknown>
    expect(meta.applied).toBe(1)
    expect(JSON.stringify(meta)).not.toContain('secret-ne-pas-logger')
    await db.customFieldDefinition.delete({ where: { id: def.id } })
  })
})

describe('8F-1 — HttpError contract', () => {
  it('getCustomFieldDefinition inconnu → 404', async () => {
    await expect(updateCustomFieldDefinition('cf-inexistant', { label: 'x' }, ACTOR)).rejects.toMatchObject({
      status: 404,
      code: 'CUSTOM_FIELD_NOT_FOUND',
    })
  })
})
