'use client'

/** Client HTTP HPP : fetch JSON + gestion d'erreurs homogène. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      window.location.href = '/login'
    }
    throw new Error((data as { error?: string }).error ?? `Erreur ${res.status}`)
  }
  return data as T
}

/* Formatage déterministe SSR/client (évite les mismatchs d'hydration #418) :
 * séparateurs fixes, timeZone UTC explicite, sans Intl côté runtime. */
function groupDigits(n: number): string {
  const neg = n < 0 ? '-' : ''
  const int = String(Math.abs(Math.round(n)))
  return neg + int.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')
}

export function fmtMoney(v: number, currency = 'USD') {
  return `${groupDigits(v)} ${currency}`
}

const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

export function fmtDate(d: string | Date) {
  const dt = typeof d === 'string' ? new Date(d) : d
  const day = String(dt.getUTCDate()).padStart(2, '0')
  return `${day} ${MONTHS_FR[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`
}

export function fmtDateTime(d: string | Date) {
  const dt = typeof d === 'string' ? new Date(d) : d
  const day = String(dt.getUTCDate()).padStart(2, '0')
  const hh = String(dt.getUTCHours()).padStart(2, '0')
  const mm = String(dt.getUTCMinutes()).padStart(2, '0')
  return `${day} ${MONTHS_FR[dt.getUTCMonth()]}, ${hh}:${mm}`
}

/** Écart en jours (affichage "il y a 3j") — client-safe. */
export function daysAgo(d: string | Date, now = new Date()): number {
  const dt = typeof d === 'string' ? new Date(d) : d
  return Math.floor((now.getTime() - dt.getTime()) / 86400_000)
}
