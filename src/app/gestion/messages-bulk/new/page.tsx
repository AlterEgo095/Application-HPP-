'use client'

/**
 * /gestion/messages-bulk/new — Phase 8C : wizard d'envoi groupé en 4 étapes.
 * Catégorie → Contenu → Cible → Confirmation (preview obligatoire).
 */
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { MassMessageWizard } from '@/components/hpp/mass-message/mass-message-wizard'

export default function MessagesBulkNewPage() {
  return (
    <div className="space-y-3">
      <header className="flex items-center gap-2">
        <Link href="/gestion/messages-bulk" aria-label="Retour à la liste" className="rounded-full p-2 text-slate-500 hover:bg-slate-100">
          <ArrowLeft className="h-4 w-4" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold text-slate-900">Nouveau message groupé</h1>
      </header>
      <MassMessageWizard />
    </div>
  )
}
