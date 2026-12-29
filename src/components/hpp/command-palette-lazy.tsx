'use client'

/**
 * Phase 8G-2 (restauration) — Chargement différé de la palette ⌘K.
 * ssr:false + loading:null : le bundle cmdk n'est jamais dans le chemin de
 * rendu serveur du shell gestion (léger au premier paint).
 */
import dynamic from 'next/dynamic'

const CommandPalette = dynamic(() => import('./command-palette'), { ssr: false, loading: () => null })

export default function CommandPaletteLazy() {
  return <CommandPalette />
}
