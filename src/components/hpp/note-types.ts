/** Types de notes partagés (client-safe, sans import DB). */
export const NOTE_TYPES_CLIENT = ['NOTE', 'CALL', 'EMAIL', 'MEETING', 'OTHER'] as const

export const TYPE_STYLES_CLIENT: Record<string, string> = {
  NOTE: 'bg-blue-100 text-blue-800',
  CALL: 'bg-green-100 text-green-800',
  EMAIL: 'bg-violet-100 text-violet-800',
  MEETING: 'bg-amber-100 text-amber-800',
  OTHER: 'bg-slate-100 text-slate-700',
}
