/**
 * Machine à états pipeline (Phase 2 §3.3) — validation stricte côté serveur.
 * NEW → TRIAGED | ARCHIVED ; TRIAGED → CONVERTED | ARCHIVED ;
 * CONVERTED → ARCHIVED ; ARCHIVED → (terminal).
 * Toute transition invalide → refusée (interdit 19).
 */
export const PIPELINE_STATUSES = ['NEW', 'TRIAGED', 'CONVERTED', 'ARCHIVED'] as const
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number]

export const PIPELINE_TRANSITIONS: Record<PipelineStatus, PipelineStatus[]> = {
  NEW: ['TRIAGED', 'ARCHIVED'],
  TRIAGED: ['CONVERTED', 'ARCHIVED'],
  CONVERTED: ['ARCHIVED'],
  ARCHIVED: [],
}

export function isPipelineStatus(v: string): v is PipelineStatus {
  return (PIPELINE_STATUSES as readonly string[]).includes(v)
}

/** Peut-on passer de `from` à `to` ? */
export function canTransition(from: string, to: string): boolean {
  if (!isPipelineStatus(from) || !isPipelineStatus(to)) return false
  return PIPELINE_TRANSITIONS[from].includes(to)
}

/** Valide et renvoie un message d'erreur humain si invalide. */
export function validateTransition(from: string, to: string): { ok: true } | { ok: false; message: string } {
  if (canTransition(from, to)) return { ok: true }
  if (!isPipelineStatus(from) || !isPipelineStatus(to)) {
    return { ok: false, message: 'Statut inconnu' }
  }
  const allowed = PIPELINE_TRANSITIONS[from]
  return {
    ok: false,
    message:
      allowed.length === 0
        ? `Statut ${from} terminal : aucune transition possible`
        : `Transition ${from} → ${to} non autorisée (autorisées : ${allowed.join(', ')})`,
  }
}

/** Colonnes kanban dans l'ordre d'affichage. */
export const PIPELINE_COLUMNS: PipelineStatus[] = ['NEW', 'TRIAGED', 'CONVERTED', 'ARCHIVED']
