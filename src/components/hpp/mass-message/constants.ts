/** Phase 8C — constantes partagées messagerie en masse (couleurs catégories D-P8C-1,
 *  labels cibles D-P8C-2, libellés canaux D-P8C-3). Announce=brand, Meeting=accent,
 *  Info=muted, Alert=danger — palette existante du design system HPP. */
import type { MassCategory, MassTargetType, MassChannel } from '@/lib/hpp-mass-message'

export const CATEGORY_META: Record<MassCategory, { label: string; color: string; softBg: string; description: string }> = {
  ANNOUNCEMENT: { label: 'Annonce', color: '#0B5FFF', softBg: 'bg-blue-50 text-[#0B5FFF] ring-blue-100', description: 'Communications générales aux clients' },
  MEETING: { label: 'Réunion', color: '#D97706', softBg: 'bg-amber-50 text-amber-700 ring-amber-100', description: 'Convoqués, horaires, agenda' },
  INFO: { label: 'Information', color: '#64748B', softBg: 'bg-slate-100 text-slate-600 ring-slate-200', description: 'Précisions, procédures, rappels' },
  ALERT: { label: 'Alerte', color: '#DC2626', softBg: 'bg-red-50 text-red-600 ring-red-100', description: 'Urgences, retards, incidents' },
}

export const TARGET_META: Record<MassTargetType, { label: string; hint: string }> = {
  ALL_CLIENTS: { label: 'Tous les clients', hint: 'Comptes clients actifs, hors archivés' },
  ALL_STAFF: { label: 'Tout le personnel', hint: 'ADMIN · COMMERCIAL · OPERATIONS actifs' },
  TAG: { label: 'Par tag', hint: 'Clients actifs portant un tag précis' },
  GROUP: { label: 'Liste sauvegardée', hint: 'Liste de diffusion nommée (réutilisable)' },
  CUSTOM_LIST: { label: 'Sélection manuelle', hint: 'Choisir des clients un par un' },
}

export const CHANNEL_META: Record<MassChannel, { label: string; hint: string; fixed?: boolean }> = {
  IN_APP: { label: 'In-app', hint: 'Toujours actif — centre de notifications', fixed: true },
  PUSH: { label: 'Push', hint: 'Notification navigateur (Web Push)' },
  EMAIL: { label: 'Email', hint: 'File d\'attente — envoi dès SMTP actif' },
}
