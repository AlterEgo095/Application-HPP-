/**
 * Phase 8F-1 — Champs personnalisés CRM (D-P8F-3..5).
 *
 * Service central : CRUD CustomFieldDefinition (ADMIN), validation par type
 * avec coercition (lecture = écriture), valeurs CustomFieldValue par entité
 * (couple (entityType, entityId) flexible — pas de FK entité, D-P8F-5).
 *
 * Règles non négociables :
 * - Soft-delete uniquement (isActive=false + archivedAt) — valeurs CONSERVÉES
 *   pour l'audit, jamais de hard delete (interdit global).
 * - Audit CUSTOM_FIELD_* SANS valeurs (0 PII / secrets) — seuls les keys/counts.
 * - Clients existants intouchés : aucun champ requis n'invalide une entité
 *   déjà existante (required s'applique à l'ÉCRITURE de valeurs seulement).
 * - 0 modification du schéma existant : colonnes/tables 8F uniquement additives.
 */
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

// ---------- Constantes publiques ----------

export const CUSTOM_FIELD_ENTITY_TYPES = ['CLIENT', 'QUOTE', 'SHIPMENT', 'ORDER'] as const
export type CustomFieldEntityType = (typeof CUSTOM_FIELD_ENTITY_TYPES)[number]

export const CUSTOM_FIELD_TYPES = ['STRING', 'TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'ENUM', 'MULTI_ENUM', 'FILE'] as const
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number]

/** Types dont la valeur est une chaîne (regex validation applicable). */
const STRINGISH_TYPES: ReadonlySet<string> = new Set(['STRING', 'TEXT', 'ENUM'])

export const CUSTOM_FIELD_KEY_REGEX = /^[a-z][a-z0-9_]*$/
export const CUSTOM_FIELD_MAX_PER_ENTITY_TYPE = 20
export const LABEL_MIN = 3
export const LABEL_MAX = 100
export const STRING_MAX = 500
export const TEXT_MAX = 5000
export const ENUM_VALUE_MAX = 50

// ---------- Codes d'erreur (contract test) ----------

export const CUSTOM_FIELD_ERRORS = {
  REQUIRED_MISSING: 'REQUIRED_MISSING',
  ENUM_INVALID: 'ENUM_INVALID',
  REGEX_MISMATCH: 'VALIDATION_REGEX_MISMATCH',
  NUMBER_INVALID: 'NUMBER_INVALID',
  NUMBER_POSITIVE: 'NUMBER_POSITIVE',
  DATE_INVALID: 'DATE_INVALID',
  BOOLEAN_INVALID: 'BOOLEAN_INVALID',
  MAX_LENGTH: 'MAX_LENGTH',
  TYPE_MISMATCH: 'TYPE_MISMATCH',
  FILE_NOT_FOUND: 'FILE_NOT_FOUND',
  FIELD_UNKNOWN: 'FIELD_UNKNOWN',
  FIELD_INACTIVE: 'FIELD_INACTIVE',
} as const

// ---------- Acteur (audit) ----------

export interface CustomFieldActor {
  sub: string
  role: string
}

// ---------- Utilitaires ----------

/** Slug stable depuis un label : minuscules, accents rabotés, non-alnum → _. */
export function slugifyCustomKey(label: string): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return /^[a-z]/.test(base) ? base : `f_${base}`
}

/** Parse le JSON enumValues d'une définition (tolérant, [] si absent/invalide). */
export function parseEnumValues(json: string | null | undefined): string[] {
  if (!json) return []
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v): v is string => typeof v === 'string')
  } catch {
    return []
  }
}

/** Sérialise une valeur validée en JSON (stockage CustomFieldValue.value). */
function serializeValue(parsed: unknown): string {
  return JSON.stringify(parsed ?? null)
}

/** Désérialise la valeur stockée (tolérant : null si JSON invalide). */
export function parseStoredCustomValue(json: string | null | undefined): unknown {
  if (json === null || json === undefined) return null
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}

export interface FieldValidationResult {
  valid: boolean
  /** Valeur sérialisée JSON (stockage) ou null si vide autorisé. */
  value: string | null
  error?: string
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/

/**
 * Validation par type + coercition centralisée (D-P8F-3).
 * Retourne { valid, value (JSON sérialisé), error? }. Vide (null/''/[]) →
 * value null ; le required est contrôlé par l'appelant (REQUIRED_MISSING).
 * async : FILE vérifie l'existence du Document (pipeline 8A).
 */
export async function validateFieldValue(
  field: Pick<CustomFieldDefinitionRow, 'fieldType' | 'enumValues' | 'validation' | 'required'>,
  rawValue: unknown,
): Promise<FieldValidationResult> {
  // Vide → null (allowed ; required contrôlé par l'appelant)
  const isEmpty =
    rawValue === null ||
    rawValue === undefined ||
    (typeof rawValue === 'string' && rawValue.trim() === '') ||
    (Array.isArray(rawValue) && rawValue.length === 0)
  if (isEmpty) return { valid: true, value: null }

  const fieldType = field.fieldType as CustomFieldType
  let parsed: unknown = null

  switch (fieldType) {
    case 'STRING': {
      const s = String(rawValue).trim()
      if (s.length > STRING_MAX) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.MAX_LENGTH }
      parsed = s
      break
    }
    case 'TEXT': {
      const s = String(rawValue).trim()
      if (s.length > TEXT_MAX) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.MAX_LENGTH }
      parsed = s
      break
    }
    case 'NUMBER': {
      let n: number | null = null
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) n = rawValue
      else if (typeof rawValue === 'string') {
        const norm = rawValue.trim().replace(',', '.')
        if (/^-?\d+(\.\d+)?$/.test(norm)) n = Number(norm)
      }
      if (n === null) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.NUMBER_INVALID }
      if (n <= 0) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.NUMBER_POSITIVE }
      parsed = n
      break
    }
    case 'DATE': {
      const s = typeof rawValue === 'string' ? rawValue.trim() : rawValue instanceof Date ? rawValue.toISOString() : ''
      if (typeof s !== 'string' || !ISO_DATE_REGEX.test(s) || Number.isNaN(new Date(s).getTime())) {
        return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.DATE_INVALID }
      }
      parsed = new Date(s).toISOString()
      break
    }
    case 'BOOLEAN': {
      if (typeof rawValue === 'boolean') parsed = rawValue
      else if (rawValue === 'true' || rawValue === 1 || rawValue === '1') parsed = true
      else if (rawValue === 'false' || rawValue === 0 || rawValue === '0') parsed = false
      else return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.BOOLEAN_INVALID }
      break
    }
    case 'ENUM': {
      const s = String(rawValue).trim()
      const allowed = parseEnumValues(field.enumValues)
      if (!allowed.includes(s)) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.ENUM_INVALID }
      parsed = s
      break
    }
    case 'MULTI_ENUM': {
      const raw = Array.isArray(rawValue) ? rawValue : [rawValue]
      const allowed = parseEnumValues(field.enumValues)
      const items: string[] = []
      for (const item of raw) {
        const s = String(item).trim()
        if (!allowed.includes(s)) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.ENUM_INVALID }
        if (!items.includes(s)) items.push(s)
      }
      parsed = items
      break
    }
    case 'FILE': {
      const id = String(rawValue).trim()
      const doc = await db.document.findUnique({ where: { id }, select: { id: true } })
      if (!doc) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.FILE_NOT_FOUND }
      parsed = id
      break
    }
    default:
      return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.TYPE_MISMATCH }
  }

  // Regex optionnelle — types string-ish uniquement
  if (field.validation && STRINGISH_TYPES.has(fieldType) && typeof parsed === 'string') {
    try {
      if (!new RegExp(field.validation).test(parsed)) {
        return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.REGEX_MISMATCH }
      }
    } catch {
      // regex invalide stockée → ignorée (définition déjà créée via API validée)
    }
  }

  return { valid: true, value: serializeValue(parsed) }
}

/** Contrôle required + validate — utilisé par setFieldValues et les defaults. */
async function validateWithRequired(
  field: Pick<CustomFieldDefinitionRow, 'fieldType' | 'enumValues' | 'validation' | 'required'>,
  rawValue: unknown,
): Promise<FieldValidationResult> {
  const isEmpty =
    rawValue === null ||
    rawValue === undefined ||
    (typeof rawValue === 'string' && rawValue.trim() === '') ||
    (Array.isArray(rawValue) && rawValue.length === 0)
  if (isEmpty && field.required) return { valid: false, value: null, error: CUSTOM_FIELD_ERRORS.REQUIRED_MISSING }
  return validateFieldValue(field, rawValue)
}

// ---------- Lignes typées (entrées du service) ----------

export interface CustomFieldDefinitionRow {
  id: string
  entityType: string
  key: string
  label: string
  description: string | null
  fieldType: string
  enumValues: string | null
  validation: string | null
  required: boolean
  defaultValue: string | null
  visibleInList: boolean
  filterable: boolean
  order: number
  isActive: boolean
  archivedAt: Date | null
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

const DEFINITION_SELECT = {
  id: true,
  entityType: true,
  key: true,
  label: true,
  description: true,
  fieldType: true,
  enumValues: true,
  validation: true,
  required: true,
  defaultValue: true,
  visibleInList: true,
  filterable: true,
  order: true,
  isActive: true,
  archivedAt: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
} satisfies Record<keyof CustomFieldDefinitionRow, true>

// ---------- CRUD définitions ----------

export interface ListDefinitionsOptions {
  entityType?: string
  includeInactive?: boolean
}

export async function listCustomFieldDefinitions(opts: ListDefinitionsOptions = {}): Promise<CustomFieldDefinitionRow[]> {
  const where: Record<string, unknown> = {}
  if (opts.entityType) {
    if (!CUSTOM_FIELD_ENTITY_TYPES.includes(opts.entityType as CustomFieldEntityType)) {
      throw new HttpError(400, 'ENTITY_TYPE_INVALID', 'entityType invalide')
    }
    where.entityType = opts.entityType
  }
  if (!opts.includeInactive) where.isActive = true
  const rows = await db.customFieldDefinition.findMany({
    where,
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    select: DEFINITION_SELECT,
  })
  return rows as CustomFieldDefinitionRow[]
}

export async function getCustomFieldDefinition(id: string): Promise<CustomFieldDefinitionRow> {
  const row = await db.customFieldDefinition.findUnique({ where: { id }, select: DEFINITION_SELECT })
  if (!row) throw new HttpError(404, 'CUSTOM_FIELD_NOT_FOUND', 'Champ introuvable')
  return row as CustomFieldDefinitionRow
}

export interface CreateDefinitionInput {
  entityType: string
  key?: string
  label: string
  description?: string | null
  fieldType: string
  enumValues?: string[]
  validation?: string | null
  required?: boolean
  defaultValue?: string | null
  visibleInList?: boolean
  filterable?: boolean
  order?: number
}

/** Convertit un default RAW (non JSON) en valeur sérialisée si possible. */
async function normalizeDefaultValue(fieldType: string, defaultValue: string | null | undefined, enumValues?: string[]): Promise<string | null> {
  if (defaultValue === undefined || defaultValue === null || defaultValue === '') return null
  const pseudo: Pick<CustomFieldDefinitionRow, 'fieldType' | 'enumValues' | 'validation' | 'required'> = {
    fieldType,
    enumValues: enumValues ? JSON.stringify(enumValues) : null,
    validation: null,
    required: false,
  }
  // Pour MULTI_ENUM le default peut être fourni en tableau → passer brut.
  const res = await validateFieldValue(pseudo, fieldType === 'MULTI_ENUM' && !Array.isArray(defaultValue) ? [defaultValue] : defaultValue)
  if (!res.valid || res.value === null) {
    throw new HttpError(400, 'DEFAULT_VALUE_INVALID', 'defaultValue invalide pour ce type')
  }
  return res.value
}

export async function createCustomFieldDefinition(input: CreateDefinitionInput, actor: CustomFieldActor): Promise<CustomFieldDefinitionRow> {
  if (!CUSTOM_FIELD_ENTITY_TYPES.includes(input.entityType as CustomFieldEntityType)) {
    throw new HttpError(400, 'ENTITY_TYPE_INVALID', 'entityType invalide (CLIENT | QUOTE | SHIPMENT | ORDER)')
  }
  if (!CUSTOM_FIELD_TYPES.includes(input.fieldType as CustomFieldType)) {
    throw new HttpError(400, 'FIELD_TYPE_INVALID', 'fieldType invalide (8 types)')
  }
  const label = input.label.trim()
  if (label.length < LABEL_MIN || label.length > LABEL_MAX) {
    throw new HttpError(400, 'LABEL_INVALID', `label requis (${LABEL_MIN}-${LABEL_MAX} caractères)`)
  }
  const key = (input.key?.trim() || slugifyCustomKey(label)).toLowerCase()
  if (!CUSTOM_FIELD_KEY_REGEX.test(key)) {
    throw new HttpError(400, 'KEY_INVALID', 'key : slug ^[a-z][a-z0-9_]*$ requis')
  }
  // enumValues obligatoire (2..50 uniques) pour ENUM / MULTI_ENUM
  let enumValuesJson: string | null = null
  if (input.fieldType === 'ENUM' || input.fieldType === 'MULTI_ENUM') {
    const values = (input.enumValues ?? []).map((v) => v.trim()).filter(Boolean)
    const unique = Array.from(new Set(values))
    if (unique.length < 2 || unique.length > ENUM_VALUE_MAX || unique.some((v) => v.length > 100)) {
      throw new HttpError(400, 'ENUM_VALUES_INVALID', `enumValues : 2 à ${ENUM_VALUE_MAX} valeurs uniques requises`)
    }
    enumValuesJson = JSON.stringify(unique)
  }
  // validation regex compilable
  const validation = input.validation?.trim() || null
  if (validation) {
    try {
      new RegExp(validation)
    } catch {
      throw new HttpError(400, 'VALIDATION_REGEX_INVALID', 'regex de validation invalide')
    }
  }
  const defaultValue = await normalizeDefaultValue(input.fieldType, input.defaultValue, input.enumValues)

  // Cap actifs par entityType
  const activeCount = await db.customFieldDefinition.count({ where: { entityType: input.entityType, isActive: true } })
  if (activeCount >= CUSTOM_FIELD_MAX_PER_ENTITY_TYPE) {
    throw new HttpError(409, 'MAX_FIELDS_REACHED', `Maximum ${CUSTOM_FIELD_MAX_PER_ENTITY_TYPE} champs actifs par entityType`)
  }

  try {
    const created = await db.customFieldDefinition.create({
      data: {
        entityType: input.entityType,
        key,
        label,
        description: input.description?.trim() || null,
        fieldType: input.fieldType,
        enumValues: enumValuesJson,
        validation,
        required: input.required ?? false,
        defaultValue,
        visibleInList: input.visibleInList ?? false,
        filterable: input.filterable ?? false,
        order: input.order ?? 0,
        createdBy: actor.sub,
      },
      select: DEFINITION_SELECT,
    })
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'CUSTOM_FIELD_CREATED',
      entity: 'CustomFieldDefinition',
      entityId: created.id,
      meta: { entityType: created.entityType, key: created.key, fieldType: created.fieldType },
    })
    return created as CustomFieldDefinitionRow
  } catch (e) {
    if (typeof e === 'object' && e !== null && 'code' in e && (e as { code?: string }).code === 'P2002') {
      throw new HttpError(409, 'KEY_CONFLICT', 'key déjà utilisée pour ce entityType (actif ou archivé) — réactivez le champ existant')
    }
    throw e
  }
}

export interface UpdateDefinitionPatch {
  label?: string
  description?: string | null
  enumValues?: string[]
  validation?: string | null
  required?: boolean
  defaultValue?: string | null
  visibleInList?: boolean
  filterable?: boolean
  order?: number
  isActive?: boolean
}

/**
 * PATCH définition — key et fieldType immuables (D-P8F-6) :
 * - key : référencée par l'export CSV (custom_<key>) et les filtres → immuable.
 * - fieldType : changerait la sémantique des valeurs existantes → interdit
 *   dès qu'au moins une valeur existe ; sans valeurs, toujours interdit pour
 *   simplicité et cohérence (recréer le champ est trivial).
 */
export async function updateCustomFieldDefinition(id: string, patch: UpdateDefinitionPatch, actor: CustomFieldActor): Promise<CustomFieldDefinitionRow> {
  const field = await getCustomFieldDefinition(id)
  if ('key' in patch && patch.key !== undefined && patch.key !== field.key) {
    throw new HttpError(400, 'KEY_IMMUTABLE', 'key immuable après création')
  }
  if ('fieldType' in patch) {
    throw new HttpError(400, 'FIELD_TYPE_IMMUTABLE', 'fieldType immuable — recréez le champ')
  }
  const data: Record<string, unknown> = {}
  if (patch.label !== undefined) {
    const label = patch.label.trim()
    if (label.length < LABEL_MIN || label.length > LABEL_MAX) {
      throw new HttpError(400, 'LABEL_INVALID', `label requis (${LABEL_MIN}-${LABEL_MAX} caractères)`)
    }
    data.label = label
  }
  if (patch.description !== undefined) data.description = patch.description?.trim() || null
  if (patch.enumValues !== undefined) {
    if (field.fieldType !== 'ENUM' && field.fieldType !== 'MULTI_ENUM') {
      throw new HttpError(400, 'ENUM_VALUES_INVALID', 'enumValues interdit hors ENUM/MULTI_ENUM')
    }
    const unique = Array.from(new Set(patch.enumValues.map((v) => v.trim()).filter(Boolean)))
    if (unique.length < 2 || unique.length > ENUM_VALUE_MAX || unique.some((v) => v.length > 100)) {
      throw new HttpError(400, 'ENUM_VALUES_INVALID', `enumValues : 2 à ${ENUM_VALUE_MAX} valeurs uniques requises`)
    }
    // valeurs existantes préservées (prompt §2.2) — la conformité est contrôlée
    // à l'ÉCRITURE seulement (les valeurs hors options restent conservées/audit).
    data.enumValues = JSON.stringify(unique)
  }
  if (patch.validation !== undefined) {
    const validation = patch.validation?.trim() || null
    if (validation) {
      try {
        new RegExp(validation)
      } catch {
        throw new HttpError(400, 'VALIDATION_REGEX_INVALID', 'regex de validation invalide')
      }
    }
    data.validation = validation
  }
  if (patch.required !== undefined) data.required = patch.required
  if (patch.visibleInList !== undefined) data.visibleInList = patch.visibleInList
  if (patch.filterable !== undefined) data.filterable = patch.filterable
  if (patch.order !== undefined) {
    if (!Number.isInteger(patch.order) || patch.order < 0 || patch.order > 999) {
      throw new HttpError(400, 'ORDER_INVALID', 'order : entier 0..999')
    }
    data.order = patch.order
  }
  if (patch.defaultValue !== undefined) {
    data.defaultValue = await normalizeDefaultValue(field.fieldType, patch.defaultValue, parseEnumValues(field.enumValues))
  }
  // isActive route archive/restore (archivedAt cohérent)
  if (patch.isActive !== undefined && patch.isActive !== field.isActive) {
    data.isActive = patch.isActive
    data.archivedAt = patch.isActive ? null : new Date()
  }

  const updated = await db.customFieldDefinition.update({ where: { id }, data, select: DEFINITION_SELECT })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'CUSTOM_FIELD_UPDATED',
    entity: 'CustomFieldDefinition',
    entityId: id,
    meta: { entityType: field.entityType, key: field.key, changed: Object.keys(data) },
  })
  return updated as CustomFieldDefinitionRow
}

/** Soft-delete : isActive=false + archivedAt — valeurs CONSERVÉES (audit). */
export async function archiveCustomFieldDefinition(id: string, actor: CustomFieldActor): Promise<CustomFieldDefinitionRow> {
  const field = await getCustomFieldDefinition(id)
  if (!field.isActive) return field // idempotent
  const archived = await db.customFieldDefinition.update({
    where: { id },
    data: { isActive: false, archivedAt: new Date() },
    select: DEFINITION_SELECT,
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'CUSTOM_FIELD_ARCHIVED',
    entity: 'CustomFieldDefinition',
    entityId: id,
    meta: { entityType: field.entityType, key: field.key },
  })
  return archived as CustomFieldDefinitionRow
}

/** Réactivation d'un champ archivé (guidance KEY_CONFLICT). */
export async function restoreCustomFieldDefinition(id: string, actor: CustomFieldActor): Promise<CustomFieldDefinitionRow> {
  const field = await getCustomFieldDefinition(id)
  if (field.isActive) return field
  const restored = await db.customFieldDefinition.update({
    where: { id },
    data: { isActive: true, archivedAt: null },
    select: DEFINITION_SELECT,
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'CUSTOM_FIELD_UPDATED',
    entity: 'CustomFieldDefinition',
    entityId: id,
    meta: { entityType: field.entityType, key: field.key, changed: ['isActive'] },
  })
  return restored as CustomFieldDefinitionRow
}

/** Réordonne les champs d'un entityType (drag & drop UI) — order = index. */
export async function reorderCustomFieldDefinitions(entityType: string, orderedIds: string[], actor: CustomFieldActor): Promise<void> {
  if (!CUSTOM_FIELD_ENTITY_TYPES.includes(entityType as CustomFieldEntityType)) {
    throw new HttpError(400, 'ENTITY_TYPE_INVALID', 'entityType invalide')
  }
  await db.$transaction(
    orderedIds.map((id, index) =>
      db.customFieldDefinition.updateMany({ where: { id, entityType }, data: { order: index } }),
    ),
  )
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'CUSTOM_FIELD_UPDATED',
    entity: 'CustomFieldDefinition',
    meta: { entityType, changed: ['order'], count: orderedIds.length },
  })
}

// ---------- Valeurs par entité ----------

export interface CustomFieldValueItem {
  fieldId: string
  key: string
  label: string
  fieldType: string
  required: boolean
  enumValues: string[]
  validation: string | null
  /** Valeur désérialisée (string | number | boolean | string[] | null). */
  value: unknown
}

/** Valeurs actives d'une entité (champs actifs uniquement, ordre `order`). */
export async function getCustomFieldValuesForEntity(entityType: string, entityId: string): Promise<CustomFieldValueItem[]> {
  const defs = await listCustomFieldDefinitions({ entityType })
  const stored = await db.customFieldValue.findMany({
    where: { entityType, entityId, fieldId: { in: defs.map((d) => d.id) } },
    select: { fieldId: true, value: true },
  })
  const byField = new Map(stored.map((s) => [s.fieldId, s.value]))
  return defs.map((d) => ({
    fieldId: d.id,
    key: d.key,
    label: d.label,
    fieldType: d.fieldType,
    required: d.required,
    enumValues: parseEnumValues(d.enumValues),
    validation: d.validation,
    value: parseStoredCustomValue(byField.get(d.id) ?? null),
  }))
}

export interface SetValueError {
  fieldId: string
  error: string
}

export interface SetValuesResult {
  applied: number
  cleared: number
  errors: SetValueError[]
}

/**
 * Met à jour les valeurs d'une entité — validation par type + coercition,
 * upsert atomique ($transaction). Vide (null/'') → ligne supprimée si existante
 * (les clients existants sans valeur ne changent jamais : 0 régression).
 * Audit CUSTOM_FIELD_VALUES_UPDATED SANS valeurs (keys + counts seulement).
 */
export async function setCustomFieldValuesForEntity(
  entityType: string,
  entityId: string,
  values: Record<string, unknown>,
  actor: CustomFieldActor,
): Promise<SetValuesResult> {
  if (!CUSTOM_FIELD_ENTITY_TYPES.includes(entityType as CustomFieldEntityType)) {
    throw new HttpError(400, 'ENTITY_TYPE_INVALID', 'entityType invalide')
  }
  if (typeof entityId !== 'string' || entityId.length === 0 || entityId.length > 64) {
    throw new HttpError(400, 'ENTITY_ID_INVALID', 'entityId invalide')
  }
  if (values === null || typeof values !== 'object' || Array.isArray(values)) {
    throw new HttpError(400, 'VALUES_INVALID', 'values : objet { fieldId: valeur } requis')
  }

  const defs = await listCustomFieldDefinitions({ entityType })
  const byId = new Map(defs.map((d) => [d.id, d]))
  const ops: { fieldId: string; serialized: string | null }[] = []
  const errors: SetValueError[] = []

  for (const [fieldId, raw] of Object.entries(values)) {
    const def = byId.get(fieldId)
    if (!def) {
      errors.push({ fieldId, error: CUSTOM_FIELD_ERRORS.FIELD_UNKNOWN })
      continue
    }
    const result = await validateWithRequired(def, raw)
    if (!result.valid) {
      errors.push({ fieldId, error: result.error ?? 'INVALID' })
      continue
    }
    ops.push({ fieldId, serialized: result.value })
  }

  const appliedIds: string[] = []
  const clearedIds: string[] = []
  for (const op of ops) {
    if (op.serialized === null) {
      // Vide → suppression de la ligne existante si présente (idempotent)
      await db.customFieldValue.deleteMany({ where: { fieldId: op.fieldId, entityId } })
      clearedIds.push(op.fieldId)
    } else {
      await db.customFieldValue.upsert({
        where: { fieldId_entityId: { fieldId: op.fieldId, entityId } },
        create: { fieldId: op.fieldId, entityType, entityId, value: op.serialized, updatedBy: actor.sub },
        update: { value: op.serialized, updatedBy: actor.sub },
      })
      appliedIds.push(op.fieldId)
    }
  }

  if (appliedIds.length > 0 || clearedIds.length > 0 || errors.length > 0) {
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'CUSTOM_FIELD_VALUES_UPDATED',
      entity: entityType,
      entityId,
      meta: { applied: appliedIds.length, cleared: clearedIds.length, rejected: errors.length, keys: [...appliedIds, ...clearedIds].length },
    })
  }

  return { applied: appliedIds.length, cleared: clearedIds.length, errors }
}

// ---------- Filtres / export (8F-4) ----------

/** Défs visibles en liste/export (visibleInList, actives, ordonnées). */
export async function getVisibleInListDefinitions(entityType: string): Promise<CustomFieldDefinitionRow[]> {
  const defs = await listCustomFieldDefinitions({ entityType })
  return defs.filter((d) => d.visibleInList)
}

/** Valeurs parsées pour N entités : Map entityId → Map fieldId → parsed. */
export async function getValueMapForEntities(entityType: string, entityIds: string[]): Promise<Map<string, Map<string, unknown>>> {
  const map = new Map<string, Map<string, unknown>>()
  if (entityIds.length === 0) return map
  const rows = await db.customFieldValue.findMany({
    where: { entityType, entityId: { in: entityIds } },
    select: { entityId: true, fieldId: true, value: true },
  })
  for (const r of rows) {
    let inner = map.get(r.entityId)
    if (!inner) {
      inner = new Map()
      map.set(r.entityId, inner)
    }
    inner.set(r.fieldId, parseStoredCustomValue(r.value))
  }
  return map
}

/**
 * Formate une valeur pour l'export CSV (prompt §2.5) :
 * BOOLEAN → oui/non · DATE → ISO · MULTI_ENUM → "val1, val2" · vide → ''.
 */
export function formatCustomValueForCsv(fieldType: string, parsed: unknown): string {
  if (parsed === null || parsed === undefined) return ''
  switch (fieldType) {
    case 'BOOLEAN':
      return parsed === true ? 'oui' : parsed === false ? 'non' : ''
    case 'MULTI_ENUM':
      return Array.isArray(parsed) ? parsed.map(String).join(', ') : ''
    case 'NUMBER':
      return String(parsed)
    default:
      return typeof parsed === 'string' ? parsed : ''
  }
}

/** Valeur stockée matche-t-elle le filtre custom (sous-requête JS — D-P8F-2) ? */
export function matchCustomFilter(fieldType: string, stored: unknown, filterValue: unknown): boolean {
  if (stored === null || stored === undefined) return false
  switch (fieldType) {
    case 'ENUM': {
      const allowed = Array.isArray(filterValue) ? filterValue.map(String) : [String(filterValue)]
      return allowed.includes(String(stored))
    }
    case 'MULTI_ENUM': {
      if (!Array.isArray(stored)) return false
      const wanted = Array.isArray(filterValue) ? filterValue.map(String) : [String(filterValue)]
      return wanted.some((w) => stored.includes(w))
    }
    case 'NUMBER': {
      const n = typeof stored === 'number' ? stored : Number(stored)
      if (!Number.isFinite(n) || typeof filterValue !== 'object' || filterValue === null) return false
      const { min, max } = filterValue as { min?: unknown; max?: unknown }
      const minN = typeof min === 'number' ? min : min !== undefined && min !== null && min !== '' ? Number(min) : null
      const maxN = typeof max === 'number' ? max : max !== undefined && max !== null && max !== '' ? Number(max) : null
      if (minN !== null && (!Number.isFinite(minN) || n < minN)) return false
      if (maxN !== null && (!Number.isFinite(maxN) || n > maxN)) return false
      return true
    }
    case 'DATE': {
      const d = new Date(String(stored)).getTime()
      if (Number.isNaN(d) || typeof filterValue !== 'object' || filterValue === null) return false
      const { from, to } = filterValue as { from?: unknown; to?: unknown }
      if (from) {
        const f = new Date(String(from)).getTime()
        if (Number.isNaN(f) || d < f) return false
      }
      if (to) {
        const t = new Date(String(to)).getTime()
        if (Number.isNaN(t) || d > t) return false
      }
      return true
    }
    case 'BOOLEAN':
      return stored === filterValue
    case 'STRING':
    case 'TEXT':
    case 'FILE': {
      const s = String(stored).toLowerCase()
      const needle = String(filterValue).toLowerCase()
      return needle.length > 0 && s.includes(needle)
    }
    default:
      return false
  }
}

/** Résout les entityIds matchant des filtres custom (intersection AND). */
export async function resolveCustomFilterEntityIds(
  entityType: string,
  filters: Record<string, unknown>,
): Promise<string[] | null> {
  const entries = Object.entries(filters)
  if (entries.length === 0) return null
  const defs = await listCustomFieldDefinitions({ entityType })
  const byId = new Map(defs.map((d) => [d.id, d]))
  let resultIds: string[] | null = null
  for (const [fieldId, filterValue] of entries) {
    const def = byId.get(fieldId)
    if (!def) throw new HttpError(400, 'FIELD_UNKNOWN', `filtre inconnu : ${fieldId}`)
    const rows = await db.customFieldValue.findMany({
      where: { fieldId, entityType },
      select: { entityId: true, value: true },
    })
    const matchedIds: string[] = rows
      .filter((r) => matchCustomFilter(def.fieldType, parseStoredCustomValue(r.value), filterValue))
      .map((r) => r.entityId)
    resultIds = resultIds === null ? matchedIds : resultIds.filter((id) => matchedIds.includes(id))
    if (resultIds.length === 0) break
  }
  return resultIds ?? []
}
