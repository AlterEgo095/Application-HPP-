/**
 * Phase 8C (D-P8C-4) — Welcome Back Option A : localStorage pur.
 *
 * Règles verrouillées :
 * - 0 PII : uniquement lastPage (path), lastAction (label), timestamp, dismissedAt.
 * - TTL strict : < 24h → toast retour + ResumeCard · 24h-7j → toast nouvelles
 *   activités · > 7j → RIEN.
 * - Dismiss respecté PAR SESSION (sessionStorage) — jamais re-toast dans la même session.
 * - Storage toujours défensif (Safari privé / quota / JSON corrompu → dégradation silencieuse).
 * - Horloge incohérente (timestamp futur) → NONE (aucun toast).
 */
export const WB_STORAGE_KEY = 'hpp_welcome_back'
export const WB_DISMISS_KEY = 'hpp_welcome_back_dismissed'

export interface WelcomeBackEntry {
  lastPage: string
  lastAction: string
  timestamp: number
  dismissedAt: number | null
}

export type WelcomeBackMode = 'RETURN_SOON' | 'RETURN_LATER' | 'NONE'

export interface WelcomeBackState {
  mode: Exclude<WelcomeBackMode, 'NONE'>
  entry: WelcomeBackEntry
}

const DAY_MS = 86_400_000

/** Catégorisation D-P8C-4 : <24h / 24h-7j / >7j (ou entrée absente). */
export function classifyEntry(timestamp: number, now: number): WelcomeBackMode {
  const age = now - timestamp
  if (!Number.isFinite(age) || age < 0) return 'NONE'
  if (age < DAY_MS) return 'RETURN_SOON'
  if (age < 7 * DAY_MS) return 'RETURN_LATER'
  return 'NONE'
}

/** Mapping route → libellé d'action (aucune donnée personnelle, que des routes). */
const ROUTE_ACTIONS: [string, string][] = [
  // Portail client
  ['/portail/home', 'Accueil portail'],
  ['/portail/shipments', 'Consultation expédition'],
  ['/portail/quotes', 'Consultation devis'],
  ['/portail/orders', 'Consultation commande'],
  ['/portail/invoices', 'Consultation facture'],
  ['/portail/payments', 'Consultation paiements'],
  ['/portail/claims', 'Consultation réclamation'],
  ['/portail/documents', 'Consultation documents'],
  ['/portail/messages', 'Consultation messages'],
  ['/portail/notifications', 'Consultation notifications'],
  ['/portail/profile', 'Profil'],
  // Gestion staff
  ['/gestion/dashboard', 'Tableau de bord'],
  ['/gestion/pipeline', 'Pipeline commercial'],
  ['/gestion/clients', 'Gestion clients'],
  ['/gestion/my-clients', 'Portefeuille clients'],
  ['/gestion/shipments', 'Gestion expéditions'],
  ['/gestion/scan', 'Scan colis'],
  ['/gestion/quotes', 'Gestion devis'],
  ['/gestion/orders', 'Gestion commandes'],
  ['/gestion/invoices', 'Gestion factures'],
  ['/gestion/payments', 'Gestion paiements'],
  ['/gestion/claims', 'Gestion réclamations'],
  ['/gestion/followups', 'Suivi relances'],
  ['/gestion/documents', 'Gestion documents'],
  ['/gestion/messages', 'Messages clients'],
  ['/gestion/messages-bulk', 'Messages en masse'],
  ['/gestion/reports', 'Rapports'],
  ['/gestion/audit', "Journal d'audit"],
  ['/gestion/more/templates', 'Modèles de documents'],
  ['/gestion/more/recipient-lists', 'Listes de diffusion'],
  ['/gestion/more/settings', 'Configuration'],
  ['/gestion/more/system', 'Système'],
  ['/gestion/more/users', 'Gestion équipe'],
  ['/gestion/more/tags', 'Gestion tags'],
]

export function routeActionLabel(pathname: string): string {
  const clean = pathname.split('?')[0].split('#')[0]
  for (const [prefix, label] of ROUTE_ACTIONS) {
    if (clean === prefix || clean.startsWith(`${prefix}/`) || clean.startsWith(`${prefix}?`)) return label
  }
  // Fiches détaillées : /gestion/shipments/[id] → le préfixe a déjà matché ;
  // tout le reste → libellé neutre générique (aucune donnée PII).
  return 'Navigation précédente'
}

type MinimalStorage = { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** Lecture défensive : JSON corrompu / shape invalide → null (jamais de throw). */
export function readWelcomeBackEntry(storage: MinimalStorage | undefined | null, key = WB_STORAGE_KEY): WelcomeBackEntry | null {
  try {
    const raw = storage?.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const e = parsed as Record<string, unknown>
    if (typeof e.lastPage !== 'string' || typeof e.lastAction !== 'string' || typeof e.timestamp !== 'number') return null
    return {
      lastPage: e.lastPage,
      lastAction: e.lastAction,
      timestamp: e.timestamp,
      dismissedAt: typeof e.dismissedAt === 'number' ? e.dismissedAt : null,
    }
  } catch {
    return null
  }
}

/** Écriture défensive : quota / mode privé → silencieux (feature dégradée, 0 crash). */
export function writeWelcomeBackEntry(storage: MinimalStorage | undefined | null, entry: WelcomeBackEntry, key = WB_STORAGE_KEY): void {
  try {
    storage?.setItem(key, JSON.stringify(entry))
  } catch {
    // silencieux — localStorage indisponible
  }
}
