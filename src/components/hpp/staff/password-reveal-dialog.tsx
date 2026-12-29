'use client'

/**
 * PasswordRevealDialog — affichage du password temporaire UNE SEULE FOIS
 * (Phase 7.5 GAP-ADMIN-1, interdit 9) avec bouton copier.
 * Une fois fermé, le password n'est plus disponible nulle part dans l'app.
 */
import { useState } from 'react'
import { Copy, Check, AlertTriangle } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

export function PasswordRevealDialog({
  revealed,
  onClose,
}: {
  revealed: { name: string; email: string; password: string } | null
  onClose: () => void
}) {
  // `copied` est remis à zéro via le `key` passé par les parents (remount par password).
  const [copied, setCopied] = useState(false)

  async function copy() {
    if (!revealed) return
    try {
      await navigator.clipboard.writeText(revealed.password)
      setCopied(true)
      toast('Copié — collez-le dans un canal sécurisé')
    } catch {
      toast.error('Copie impossible', { description: 'Sélectionnez le mot de passe manuellement.' })
    }
  }

  return (
    <Dialog open={Boolean(revealed)} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-sm rounded-2xl" data-testid="password-reveal">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            Mot de passe temporaire
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Compte : <span className="font-semibold text-slate-700">{revealed?.name}</span> ({revealed?.email})
          </p>
          <div className="rounded-xl bg-slate-900 p-4 text-center">
            <code data-testid="temp-password" className="select-all font-mono text-lg font-bold tracking-wider text-teal-300">
              {revealed?.password}
            </code>
          </div>
          <p className="text-xs font-medium text-rose-600">
            Ce mot de passe ne sera plus jamais affiché. Transmettez-le de façon sécurisée et invitez le membre à le changer dès sa première connexion.
          </p>
          <div className="flex gap-2">
            <Button
              onClick={copy}
              className="h-11 flex-1 rounded-xl bg-[#0B5FFF] font-semibold hover:bg-[#0950e0]"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copié' : 'Copier'}
            </Button>
            <Button
              onClick={onClose}
              variant="outline"
              className="h-11 flex-1 rounded-xl font-semibold"
              data-testid="password-reveal-close"
            >
              Fermer
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
