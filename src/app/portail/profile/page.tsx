'use client'

/**
 * /portail/profile — profil + sécurité enrichi (Phase 5 + Phase 6.5 + 8D-2) :
 * changement de mot de passe, sessions actives révocables, déconnexion globale,
 * WebAuthn (Face ID / empreinte — D20), notifications push (D18 : statut + test),
 * section « Données collectées » (transparence RGPD D-P8D-2/3/4=A) + droit à
 * l'effacement total (DELETE /api/portail/profile/data).
 */
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Bell, BellOff, LogOut, Loader2, KeyRound, MonitorSmartphone, ScanFace, ShieldCheck, Smartphone, MapPin, MessageCircle, BarChart3, Trash2, RefreshCw } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { BiometricPrompt, WebAuthnCredentials } from '@/components/ui/BiometricPrompt'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { enqueueMutation } from '@/lib/hpp-offline'
import { pushPermission, pushSupported, subscribePush, unsubscribePush } from '@/lib/hpp-push-client'
import { requestLocationOnce } from '@/hooks/use-geolocation-consent'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface CollectedData {
  device: { model: string; os: string } | null
  location: { lat: number; lng: number; accuracy: number | null; at: string } | null
  whatsapp: string | null
  analytics: { sessionCount: number; lastActionAt: string | null }
  consents: { DEVICE_INFO: boolean; GEOLOCATION: boolean; WHATSAPP: boolean; ANALYTICS: boolean }
}

interface ProfileData {
  client: { name: string; email: string; phone?: string; city?: string; country?: string; createdAt: string } | null
  sessions: { id: string; scope: string; createdAt: string; expiresAt: string }[]
}

interface CredRow {
  id: string
  deviceName: string | null
  transports: string | null
  createdAt: string
  lastUsedAt: string | null
}

export default function PortailProfile() {
  const router = useRouter()
  const [me, setMe] = useState<ProfileData | null>(null)
  const [creds, setCreds] = useState<CredRow[]>([])
  const [busy, setBusy] = useState(false)
  const [pwdOpen, setPwdOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm2, setConfirm2] = useState('')
  const [pwdBusy, setPwdBusy] = useState(false)
  const [pushState, setPushState] = useState<'unsupported' | 'granted' | 'default' | 'denied'>('default')
  // Phase 8D-2 — transparence des données collectées
  const [collected, setCollected] = useState<CollectedData | null>(null)
  const [waInput, setWaInput] = useState('')
  const [waBusy, setWaBusy] = useState(false)
  const [geoBusy, setGeoBusy] = useState(false)
  const [wipeOpen, setWipeOpen] = useState(false)
  const [wipeBusy, setWipeBusy] = useState(false)

  const load = useCallback(() => {
    return Promise.all([
      api<ProfileData>('/api/portail/profile').catch(() => null),
      api<{ items: CredRow[] }>('/api/portail/profile/webauthn/credentials').then((d) => setCreds(d.items)).catch(() => setCreds([])),
      api<CollectedData>('/api/portail/profile/data')
        .then((d) => {
          setCollected(d)
          setWaInput(d.whatsapp ?? '')
        })
        .catch(() => setCollected(null)),
    ]).then(([profile]) => {
      if (profile) setMe(profile)
    })
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    setPushState(pushSupported() ? (pushPermission() as 'granted' | 'default' | 'denied') : 'unsupported')
    return () => clearTimeout(t)
  }, [load])

  async function logout() {
    setBusy(true)
    try {
      await api('/api/auth/portail/logout', { method: 'POST' })
      router.push('/login')
    } finally {
      setBusy(false)
    }
  }

  async function changePassword() {
    if (next !== confirm2) {
      toast.error('Les deux mots de passe ne correspondent pas')
      return
    }
    setPwdBusy(true)
    try {
      await api('/api/portail/profile/password', {
        method: 'POST',
        body: JSON.stringify({ current, next }),
      })
      toast.success('Mot de passe modifié — reconnectez-vous')
      router.push('/login')
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setPwdBusy(false)
    }
  }

  async function logoutAll() {
    try {
      await api('/api/portail/profile/logout-all', { method: 'POST' })
      toast.success('Toutes les sessions ont été déconnectées')
      router.push('/login')
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }

  async function revokeSession(id: string) {
    try {
      await api(`/api/portail/profile/sessions/${id}`, { method: 'DELETE' })
      toast.success('Session révoquée')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }

  async function togglePush() {
    if (pushState === 'granted') {
      const ok = await unsubscribePush()
      toast[ok ? 'success' : 'error'](ok ? 'Notifications désactivées sur cet appareil' : 'Désactivation impossible')
      setPushState(pushSupported() ? (pushPermission() as 'granted' | 'default' | 'denied') : 'unsupported')
      return
    }
    const r = await subscribePush()
    if (r.ok) {
      toast.success('Notifications activées')
    } else {
      toast.error(r.error ?? 'Activation impossible')
    }
    setPushState(pushSupported() ? (pushPermission() as 'granted' | 'default' | 'denied') : 'unsupported')
  }

  /** Phase 8D-2 — enregistre le WhatsApp saisi manuellement (consentement serveur).
   *  8H-1 : hors ligne → queue IndexedDB (replay PATCH au retour réseau). */
  async function saveWhatsapp() {
    setWaBusy(true)
    try {
      const payload = { whatsappNumber: waInput.trim() }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueMutation('whatsapp-update', '/api/portail/profile/data', payload, { method: 'PATCH', silent: true })
        toast('Numéro WhatsApp enregistré — en attente de synchronisation', { icon: '⏳' })
        return
      }
      await api('/api/portail/profile/data', { method: 'PATCH', body: JSON.stringify(payload) })
      toast.success('Numéro WhatsApp enregistré')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setWaBusy(false)
    }
  }

  /** Phase 8D-2 — re-demande UNE position (bouton explicite, si consenti). */
  async function refreshLocation() {
    setGeoBusy(true)
    try {
      const r = await requestLocationOnce(true)
      if (r === 'sent') {
        toast.success('Position actualisée')
        await load()
      } else if (r === 'consent_missing') {
        toast.error('Consentement localisation requis — gérez-le dans vos consentements')
      } else if (r === 'denied') {
        toast('Localisation non disponible')
      }
    } finally {
      setGeoBusy(false)
    }
  }

  /** Phase 8D-2 — droit à l'effacement total (purge + révocation des 4 finalités). */
  async function wipeData() {
    setWipeBusy(true)
    try {
      await api('/api/portail/profile/data', { method: 'DELETE' })
      try {
        localStorage.removeItem('geo_collected_at')
        sessionStorage.removeItem('geo_session_done')
      } catch {
        // storage indisponible — purge serveur déjà effectuée
      }
      toast.success('Données effacées — vos consentements ont été révoqués')
      router.push('/portail/profile/consent')
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      setWipeBusy(false)
    }
  }

  async function testPush() {
    try {
      const res = await fetch('/api/portail/notifications/test', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (res.ok) {
        toast.success('Push de test envoyée', { description: `Envoyée : ${d.sent ?? 0} · expirée : ${d.expired ?? 0}` })
      } else {
        toast.error(d.message ?? 'Test non autorisé sur cet environnement')
      }
    } catch {
      toast.error('Erreur réseau')
    }
  }

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold text-slate-900">Profil</h1>

      {me?.client ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-lg font-semibold text-slate-900">{me.client.name}</p>
          <p className="text-sm text-slate-600">{me.client.email}</p>
          {me.client.phone && <p className="text-sm text-slate-600">{me.client.phone}</p>}
          <p className="mt-2 text-xs text-slate-500">Client depuis le {fmtDateTime(me.client.createdAt)}</p>
        </section>
      ) : (
        <p className="text-sm text-slate-500">Chargement…</p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Sécurité
        </h2>
        <ul className="mt-2 space-y-1 text-sm text-slate-600">
          <li>Session sécurisée (cookie HttpOnly, expiration 2 h)</li>
        </ul>

        {/* Phase 6.5 D20 — biométrie */}
        <h3 className="mt-4 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <ScanFace className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Face ID / empreinte
        </h3>
        <WebAuthnCredentials items={creds} onChanged={() => void load()} />
        <BiometricPrompt onChanged={() => void load()} />

        <Button
          type="button"
          variant="outline"
          onClick={() => setPwdOpen(true)}
          className="mt-3 w-full rounded-xl"
          aria-label="Changer le mot de passe"
        >
          <KeyRound className="h-4 w-4" aria-hidden /> Changer le mot de passe
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={logoutAll}
          className="mt-2 w-full rounded-xl border-amber-200 text-amber-800 hover:bg-amber-50"
          aria-label="Déconnecter tous les appareils"
        >
          <MonitorSmartphone className="h-4 w-4" aria-hidden /> Déconnecter tous les appareils
        </Button>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <Bell className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Notifications push
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          {pushState === 'unsupported' && 'Non supportées sur cet appareil/navigateur.'}
          {pushState === 'granted' && 'Activées sur cet appareil — vous recevez les alertes HPP.'}
          {pushState === 'default' && 'Désactivées — activez-les pour être alerté en temps réel.'}
          {pushState === 'denied' && 'Refusées dans le navigateur — réactivables via les réglages du site.'}
        </p>
        {pushState !== 'unsupported' && pushState !== 'denied' && (
          <Button
            type="button"
            variant="outline"
            onClick={togglePush}
            className="mt-2 w-full rounded-xl"
            aria-label={pushState === 'granted' ? 'Désactiver les notifications push' : 'Activer les notifications push'}
          >
            {pushState === 'granted' ? <BellOff className="h-4 w-4" aria-hidden /> : <Bell className="h-4 w-4" aria-hidden />}
            {pushState === 'granted' ? 'Désactiver les notifications' : 'Activer les notifications'}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={testPush}
          className="mt-2 w-full rounded-xl text-xs"
          aria-label="Tester les notifications"
        >
          Tester les notifications
        </Button>
      </section>

      {/* Phase 8D-1 (D-P8D-7=A) : accès self-service aux consentements granulaires */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Consentements &amp; données
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Contrôlez les données collectées (appareil, localisation, WhatsApp) — révocable à tout moment.
            </p>
          </div>
          <a
            href="/portail/profile/consent"
            className="shrink-0 rounded-lg px-3 py-2 text-xs font-semibold text-[#0B5FFF] hover:bg-blue-50"
          >
            Gérer
          </a>
        </div>
      </section>

      {/* Phase 8D-2 (D-P8D-2/3/4=A) : transparence RGPD — données collectées */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="collected-data-section">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Données collectées
        </h2>

        {!collected ? (
          <p className="mt-2 text-sm text-slate-500">Chargement…</p>
        ) : (
          // État vide UNIQUEMENT si aucune donnée ET aucun éditeur pertinent
          // (le champ WhatsApp reste accessible dès que son consentement est actif).
          collected.device === null &&
          collected.location === null &&
          collected.whatsapp === null &&
          collected.analytics.sessionCount === 0 &&
          !collected.consents.WHATSAPP ? (
            <p className="mt-3 rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
              Aucune donnée collectée. Activez les consentements pour bénéficier d&apos;une expérience personnalisée.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {collected.device && (
                <li className="flex items-start gap-3 rounded-xl border border-slate-200 p-3" data-testid="collected-device">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5FFF]" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-800">{collected.device.model}</p>
                    <p className="text-xs text-slate-500">{collected.device.os} · collecté à la connexion</p>
                  </div>
                </li>
              )}
              {collected.location && (
                <li className="flex items-start gap-3 rounded-xl border border-slate-200 p-3" data-testid="collected-location">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5FFF]" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-800">
                      Dernière position ({collected.location.lat.toFixed(3)}, {collected.location.lng.toFixed(3)})
                    </p>
                    <p className="text-xs text-slate-500">enregistrée {fmtDateTime(collected.location.at)}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={refreshLocation}
                      disabled={geoBusy}
                      className="mt-2 h-9 rounded-lg text-xs"
                      aria-label="Actualiser ma position"
                    >
                      {geoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
                      Actualiser
                    </Button>
                  </div>
                </li>
              )}
              <li className="flex items-start gap-3 rounded-xl border border-slate-200 p-3" data-testid="collected-whatsapp">
                <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5FFF]" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-800">WhatsApp</p>
                  {collected.consents.WHATSAPP ? (
                    <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                      <Input
                        value={waInput}
                        onChange={(e) => setWaInput(e.target.value)}
                        placeholder="+243 8XX XXX XXX"
                        inputMode="tel"
                        aria-label="Numéro WhatsApp"
                        className="rounded-xl"
                      />
                      <Button
                        type="button"
                        onClick={saveWhatsapp}
                        disabled={waBusy || waInput.trim() === (collected.whatsapp ?? '')}
                        className="h-10 shrink-0 rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
                        aria-label="Enregistrer le numéro WhatsApp"
                      >
                        {waBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : 'Enregistrer'}
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Consentement WhatsApp inactif — activez-le dans <a href="/portail/profile/consent" className="font-semibold text-[#0B5FFF]">Gérer mes consentements</a>.</p>
                  )}
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-xl border border-slate-200 p-3" data-testid="collected-analytics">
                <BarChart3 className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5FFF]" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-800">
                    {collected.analytics.sessionCount} session{collected.analytics.sessionCount > 1 ? 's' : ''} enregistrée{collected.analytics.sessionCount > 1 ? 's' : ''}
                  </p>
                  <p className="text-xs text-slate-500">
                    {collected.analytics.lastActionAt ? `dernière activité ${fmtDateTime(collected.analytics.lastActionAt)}` : 'aucune activité enregistrée'}
                  </p>
                </div>
              </li>
            </ul>
          )
        )}

        <Button
          type="button"
          onClick={() => setWipeOpen(true)}
          variant="outline"
          className="mt-4 w-full rounded-xl border-red-200 text-red-700 hover:bg-red-50"
          aria-label="Effacer mes données"
        >
          <Trash2 className="h-4 w-4" aria-hidden /> Effacer mes données
        </Button>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">Sessions actives ({me?.sessions.length ?? 0})</h2>
        <ul className="mt-2 space-y-2">
          {(me?.sessions ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
              <div className="text-sm">
                <p className="font-medium text-slate-800">Appareil {s.scope === 'PORTAIL' ? 'client' : s.scope}</p>
                <p className="text-xs text-slate-500">
                  ouverte {fmtDateTime(s.createdAt)} · expire {fmtDateTime(s.expiresAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => revokeSession(s.id)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
              >
                Révoquer
              </button>
            </li>
          ))}
          {(me?.sessions.length ?? 0) === 0 && <li className="text-sm text-slate-500">Aucune autre session active.</li>}
        </ul>
      </section>

      <Button
        onClick={logout}
        disabled={busy}
        variant="outline"
        className="w-full rounded-xl border-red-200 text-red-700 hover:bg-red-50"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
        Se déconnecter
      </Button>

      <BottomSheet open={pwdOpen} onOpenChange={setPwdOpen} title="Changer le mot de passe">
        <div className="space-y-3 pb-4">
          <div className="space-y-1.5">
            <Label htmlFor="pwd-current">Mot de passe actuel</Label>
            <Input id="pwd-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pwd-next">Nouveau mot de passe (min. 10)</Label>
            <Input id="pwd-next" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pwd-confirm">Confirmer</Label>
            <Input id="pwd-confirm" type="password" value={confirm2} onChange={(e) => setConfirm2(e.target.value)} autoComplete="new-password" />
          </div>
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            Tous vos appareils seront déconnectés après le changement (sécurité).
          </p>
          <Button
            type="button"
            onClick={changePassword}
            disabled={pwdBusy || !current || next.length < 10 || next !== confirm2}
            className="w-full rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
          >
            {pwdBusy ? 'Modification…' : 'Confirmer le changement'}
          </Button>
        </div>
      </BottomSheet>

      {/* Phase 8D-2 — confirmation du droit à l'effacement total (irréversible) */}
      <BottomSheet open={wipeOpen} onOpenChange={setWipeOpen} title="Effacer mes données">
        <div className="space-y-3 pb-4">
          <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
            Cette action supprimera toutes vos données collectées (appareil, géolocalisation, WhatsApp, compteurs d&apos;utilisation) et révoquera tous vos consentements. Action irréversible.
          </p>
          <p className="text-xs text-slate-500">Aucune perte de service : l&apos;application reste pleinement fonctionnelle sans ces données.</p>
          <Button
            type="button"
            onClick={wipeData}
            disabled={wipeBusy}
            className="w-full rounded-xl bg-red-600 text-white hover:bg-red-700"
            aria-label="Confirmer l'effacement de mes données"
          >
            {wipeBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
            {wipeBusy ? 'Effacement…' : 'Confirmer l\u2019effacement'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setWipeOpen(false)}
            disabled={wipeBusy}
            className="w-full rounded-xl"
          >
            Annuler
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}
