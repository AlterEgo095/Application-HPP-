/**
 * Phase 8G (D-P8G-4=A) — les 5 emojis de réaction FIXES d'un commentaire de note.
 * Module partagé SANS dépendance serveur (importable côté client pour les
 * boutons de réaction) — hpp-notes-collab.ts le ré-exporte côté service.
 */
export const NOTE_EMOJIS = ['👍', '✅', '⚠️', '🔥', '👀'] as const

export type NoteEmoji = (typeof NOTE_EMOJIS)[number]

export function isNoteEmoji(v: string): v is NoteEmoji {
  return (NOTE_EMOJIS as readonly string[]).includes(v)
}
