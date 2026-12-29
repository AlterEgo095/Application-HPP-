'use client'

/**
 * StaffCreateSheet — BottomSheet création staff (Phase 7.5 GAP-ADMIN-1).
 * Mode TEMP_PASSWORD (défaut) : password 16 chars généré serveur, affiché en
 * clair UNE SEULE FOIS via PasswordRevealDialog (interdits 9).
 * Mode INVITATION : nécessite SMTP actif (503 SMTP_DORMANT sinon → fallback UI).
 */
import { useState } from 'react'
import { Copy, Loader2, UserPlus, Mail } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { PasswordRevealDialog } from '@/components/hpp/staff/password-reveal-dialog'
import { api } from '@/lib/hpp-client'
import { toast } from 'sonner'

interface CreateResult {
  ok: boolean
  id: string
  name: string
  email: string
  tempPassword?: string
}

export function StaffCreateSheet({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCreated: () => void
}) {
  const [form, setForm] = useState({ name: '', email: '', role: 'COMMERCIAL', mode: 'TEMP_PASSWORD' as 'TEMP_PASSWORD' | 'INVITATION' })
  const [busy, setBusy] = useState(false)
  const [revealed, setRevealed] = useState<{ name: string; email: string; password: string } | null>(null)

  async function submit() {
    setBusy(true)
    try {
      const res = await api<CreateResult>('/api/gestion/users', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          role: form.role,
          mode: form.mode,
        }),
      })
      onOpenChange(false)
      onCreated()
      if (res.tempPassword) {
        setRevealed({ name: res.name, email: res.email, password: res.tempPassword })
      } else {
        toast('Staff créé', { description: `Lien d'invitation envoyé à ${res.email}` })
      }
      setForm({ name: '', email: '', role: 'COMMERCIAL', mode: 'TEMP_PASSWORD' })
    } catch (e) {
      toast.error('Création impossible', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <BottomSheet open={open} onOpenChange={onOpenChange} title="Créer un membre de l'équipe">
        <div className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label htmlFor="staff-name">Nom complet</Label>
            <Input
              id="staff-name"
              data-testid="staff-name"
              placeholder="Ex : Jean Kalala"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="staff-email">Email professionnel</Label>
            <Input
              id="staff-email"
              data-testid="staff-email"
              type="email"
              placeholder="prenom@hpph.net"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Rôle</Label>
            <RadioGroup
              value={form.role}
              onValueChange={(v) => setForm((f) => ({ ...f, role: v }))}
              className="grid grid-cols-3 gap-2"
            >
              {['ADMIN', 'COMMERCIAL', 'OPERATIONS'].map((r) => (
                <Label
                  key={r}
                  htmlFor={`role-${r}`}
                  className={`flex cursor-pointer items-center justify-center rounded-xl border px-2 py-2.5 text-xs font-semibold ${form.role === r ? 'border-[#0B5FFF] bg-blue-50 text-[#0B5FFF]' : 'border-slate-200 text-slate-600'}`}
                >
                  <RadioGroupItem id={`role-${r}`} value={r} className="sr-only" />
                  {r}
                </Label>
              ))}
            </RadioGroup>
          </div>
          <div className="space-y-1.5">
            <Label>Mode d'accès initial</Label>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, mode: 'TEMP_PASSWORD' }))}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left ${form.mode === 'TEMP_PASSWORD' ? 'border-[#0B5FFF] bg-blue-50' : 'border-slate-200'}`}
              >
                <UserPlus className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5FFF]" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">Mot de passe temporaire</span>
                  <span className="block text-xs text-slate-500">16 caractères générés — à transmettre de façon sécurisée, à changer à la 1re connexion.</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, mode: 'INVITATION' }))}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left ${form.mode === 'INVITATION' ? 'border-[#0B5FFF] bg-blue-50' : 'border-slate-200'}`}
              >
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5FFF]" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">Lien d'invitation par email</span>
                  <span className="block text-xs text-slate-500">Nécessite SMTP actif — sinon un mot de passe temporaire sera proposé.</span>
                </span>
              </button>
            </div>
          </div>
          <Button
            data-testid="staff-create-submit"
            className="h-12 w-full rounded-xl bg-[#0B5FFF] text-base font-semibold hover:bg-[#0950e0]"
            disabled={busy || form.name.trim().length < 2 || !/.+@.+\..+/.test(form.email)}
            onClick={submit}
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Créer le compte'}
          </Button>
        </div>
      </BottomSheet>
      <PasswordRevealDialog
        key={revealed?.password ?? "none"}
        revealed={revealed}
        onClose={() => setRevealed(null)}
      />
    </>
  )
}
