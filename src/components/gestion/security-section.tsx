'use client'

/**
 * SecuritySection (W-7) — bloc "Sécurité" de /gestion/more, pour tout le staff.
 * 1) Changement de mot de passe self-service : POST /api/auth/gestion/password
 *    {current, next} — le serveur incrémente tokenVersion + révoque tous les
 *    refresh tokens en une transaction → TOUTES les sessions (tous les appareils)
 *    sont invalidées, reconnexion requise → redirection /login après succès.
 * 2) Déconnexion globale : POST /api/auth/gestion/logout?scope=gestion&global=1
 *    (tokenVersion++ + révocation des refresh tokens + audit LOGOUT_GLOBAL).
 */
import { useState } from 'react'
import { KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/hpp-client'
import { toast } from 'sonner'

export function SecuritySection() {
  // Dialog changement de mot de passe
  const [pwOpen, setPwOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [changing, setChanging] = useState(false)
  // Déconnexion globale
  const [loggingOut, setLoggingOut] = useState(false)

  /** Changement de mot de passe : validations client puis POST, /login au succès. */
  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    if (next.length < 10) {
      toast.error('Mot de passe trop court', { description: 'Le nouveau mot de passe doit faire au moins 10 caractères.' })
      return
    }
    if (next.length > 72) {
      toast.error('Mot de passe trop long', { description: 'Le nouveau mot de passe doit faire au maximum 72 caractères.' })
      return
    }
    if (next !== confirm) {
      toast.error('Confirmation différente', { description: 'La confirmation ne correspond pas au nouveau mot de passe.' })
      return
    }
    setChanging(true)
    try {
      const res = await api<{ ok: boolean; message: string }>('/api/auth/gestion/password', {
        method: 'POST',
        body: JSON.stringify({ current, next }),
      })
      // tokenVersion++ invalide aussi la session courante → reconnexion.
      toast('Mot de passe modifié', { description: res.message })
      window.location.href = '/login'
    } catch (err) {
      toast.error('Changement impossible', { description: err instanceof Error ? err.message : 'Erreur inattendue' })
    } finally {
      setChanging(false)
    }
  }

  /** Déconnexion globale : invalide toutes les sessions de tous les appareils. */
  async function globalLogout() {
    setLoggingOut(true)
    try {
      await api('/api/auth/gestion/logout?scope=gestion&global=1', { method: 'POST' })
      toast('Déconnexion globale effectuée', { description: 'Toutes les sessions ont été fermées sur tous les appareils.' })
      window.location.href = '/login'
    } catch (err) {
      toast.error('Déconnexion impossible', { description: err instanceof Error ? err.message : 'Erreur inattendue' })
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="more-security-section">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900">
        <ShieldCheck className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Sécurité
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        Le changement de mot de passe invalide toutes les sessions (tous les appareils) — vous devrez vous reconnecter.
        La déconnexion globale clôture également toutes les sessions actives (action audité&nbsp;: LOGOUT_GLOBAL).
      </p>
      <div className="mt-3 grid gap-2">
        <Dialog
          open={pwOpen}
          onOpenChange={(v) => {
            setPwOpen(v)
            if (v) {
              // Champs remis à zéro à chaque ouverture.
              setCurrent('')
              setNext('')
              setConfirm('')
            }
          }}
        >
          <Button
            onClick={() => setPwOpen(true)}
            variant="outline"
            aria-label="Changer mon mot de passe"
            aria-haspopup="dialog"
            data-testid="security-btn-password"
            className="h-11 w-full justify-start rounded-xl border-slate-200 font-semibold text-slate-800 hover:bg-slate-50"
          >
            <KeyRound className="h-4 w-4 text-[#0B5FFF]" />
            Changer mon mot de passe
          </Button>
          <DialogContent className="max-w-sm rounded-2xl" data-testid="security-dialog-password">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4 text-[#0B5FFF]" aria-hidden />
                Changer mon mot de passe
              </DialogTitle>
              <DialogDescription>
                Minimum 10 caractères. Après validation, toutes vos sessions sont invalidées et vous devrez vous reconnecter.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={changePassword} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="security-current" className="text-xs font-semibold text-slate-700">
                  Mot de passe actuel
                </Label>
                <Input
                  id="security-current"
                  type="password"
                  autoComplete="current-password"
                  required
                  className="h-11 rounded-xl"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  disabled={changing}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="security-next" className="text-xs font-semibold text-slate-700">
                  Nouveau mot de passe
                </Label>
                <Input
                  id="security-next"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={72}
                  className="h-11 rounded-xl"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  disabled={changing}
                />
                <p className="text-[11px] text-slate-400">10 caractères minimum.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="security-confirm" className="text-xs font-semibold text-slate-700">
                  Confirmation
                </Label>
                <Input
                  id="security-confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  className="h-11 rounded-xl"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={changing}
                />
              </div>
              <Button
                type="submit"
                disabled={changing}
                data-testid="security-submit-password"
                className="h-11 w-full rounded-xl bg-[#0B5FFF] font-semibold hover:bg-[#0950e0]"
              >
                {changing ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                Valider le nouveau mot de passe
              </Button>
            </form>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="destructive"
              aria-label="Déconnexion globale — fermer toutes les sessions sur tous les appareils"
              aria-haspopup="dialog"
              data-testid="security-btn-logout-global"
              className="h-11 w-full justify-start rounded-xl font-semibold"
            >
              <LogOut className="h-4 w-4" />
              Déconnexion globale
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="max-w-sm rounded-2xl" data-testid="security-confirm-logout-global">
            <AlertDialogHeader>
              <AlertDialogTitle>Déconnexion globale ?</AlertDialogTitle>
              <AlertDialogDescription>
                Toutes vos sessions actives seront fermées sur tous les appareils (audit LOGOUT_GLOBAL). Vous devrez vous reconnecter.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={loggingOut}>Annuler</AlertDialogCancel>
              <AlertDialogAction
                onClick={globalLogout}
                disabled={loggingOut}
                data-testid="security-confirm-logout-global-btn"
                className="bg-red-600 font-semibold text-white hover:bg-red-700"
              >
                {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                Tout déconnecter
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </section>
  )
}
