'use client'

/**
 * Phase 8D-1 (D-P8D-1=A, D-P8D-7=A) — /portail/profile/consent
 * Consentement granulaire : 4 toggles (aucun pré-coché) + texte officiel
 * scrollable + « Tout accepter / Tout refuser ». Révocation = purge des
 * données concernées (async) + aucune perte de service. Mode wizard
 * (?wizard=1) : bandeau + « Passer » — utilisé après inscription.
 * Transparence : statut horodaté par finalité, version du texte affichée.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Loader2, ShieldCheck, SkipForward, WifiOff } from 'lucide-react'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { cachedFetch, enqueueMutation, onQueueChange } from '@/lib/hpp-offline'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'

interface ConsentRow {
  consentType: string
  granted: boolean
  decided: boolean
  grantedAt: string
  revokedAt: string | null
  version: string
  purgedAt: string | null
}

interface ConsentData {
  consents: ConsentRow[]
  text: string
  version: string
}

const TITLES: Record<string, string> = {
  DEVICE_INFO: 'Informations de l’appareil',
  GEOLOCATION: 'Localisation',
  WHATSAPP: 'Numéro WhatsApp',
  ANALYTICS: 'Statistiques d’utilisation',
}

const DESCRIPTIONS: Record<string, string> = {
  DEVICE_INFO: 'Modèle et système d’exploitation, collectés à la connexion pour améliorer la sécurité.',
  GEOLOCATION: 'Dernière position connue (une seule fois, à votre accord) — jamais de suivi continu.',
  WHATSAPP: 'Saisi manuellement dans votre profil, utilisé uniquement pour la communication HPP.',
  ANALYTICS: 'Compteurs simples (connexions, dernière activité) pour améliorer l’expérience.',
}

function statusOf(c: ConsentRow): { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' } {
  if (c.granted && !c.revokedAt) return { label: 'Actif', variant: 'default' }
  if (!c.decided) return { label: 'Non consenti', variant: 'outline' }
  if (c.revokedAt) return { label: `Révoqué le ${fmtDateTime(c.revokedAt)}`, variant: 'secondary' }
  return { label: 'Non consenti', variant: 'outline' }
}

export default function PortailConsentPage() {
  const [data, setData] = useState<ConsentData | null>(null)
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [wizard, setWizard] = useState(false)

  const load = useCallback(() => {
    // 8H-1 (D-P8H-1) : cache IndexedDB 24 h — décisions de consentement uniquement
    // (0 PII). Hors ligne : dernières décisions connues + bandeau stale.
    return cachedFetch<ConsentData>('/api/portail/profile/consent', undefined, { cacheKey: 'portail-consent' })
      .then((res) => {
        setData(res.data)
        setStale(res.stale)
      })
      .catch((e) => toast.error(apiErrorMessage((e as Error).message)))
  }, [])

  useEffect(() => {
    try {
      setWizard(new URLSearchParams(window.location.search).get('wizard') === '1')
    } catch {
      // SSR-safe : pas de query en dehors du navigateur
    }
    void load()
    // 8H-1 : au retour réseau, la queue rejoue les toggles → rechargement UI
    const off = onQueueChange((summary) => {
      if (summary && (summary.synced > 0 || summary.definitiveFailures > 0)) void load()
    })
    return off
  }, [load])

  /** Met à jour localement une décision (optimiste — offline ou après réponse serveur). */
  function optimistic(type: string, next: boolean) {
    setData((d) =>
      d
        ? {
            ...d,
            consents: d.consents.map((c) =>
              c.consentType === type
                ? { ...c, granted: next, decided: true, revokedAt: next ? null : (c.revokedAt ?? new Date().toISOString()) }
                : c,
            ),
          }
        : d,
    )
  }

  async function toggle(type: string, next: boolean) {
    setBusy(type)
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // 8H-1 : hors ligne → queue IndexedDB (replay auto au retour réseau) + état optimiste
        optimistic(type, next)
        await enqueueMutation(next ? 'consent-grant' : 'consent-revoke', `/api/portail/profile/consent/${type}`, undefined, {
          method: next ? 'POST' : 'DELETE',
          silent: true,
        })
        toast(`Consentement « ${TITLES[type]} » ${next ? 'accordé' : 'révoqué'} — en attente de synchronisation`, {
          icon: '⏳',
        })
        return
      }
      if (next) {
        await api(`/api/portail/profile/consent/${type}`, { method: 'POST' })
        toast.success(`Consentement « ${TITLES[type]} » accordé`)
      } else {
        await api(`/api/portail/profile/consent/${type}`, { method: 'DELETE' })
        toast.success(`Consentement « ${TITLES[type]} » révoqué — données concernées supprimées`)
      }
      optimistic(type, next)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(null)
    }
  }

  async function all(next: boolean) {
    setBusy(next ? 'all-accept' : 'all-refuse')
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // 8H-1 : offline → une seule mutation accept-all / refuse-all en queue
        setData((d) =>
          d
            ? {
                ...d,
                consents: d.consents.map((c) => ({
                  ...c,
                  granted: next,
                  decided: true,
                  revokedAt: next ? null : (c.revokedAt ?? new Date().toISOString()),
                })),
              }
            : d,
        )
        await enqueueMutation(next ? 'consent-grant' : 'consent-revoke', `/api/portail/profile/consent/${next ? 'accept-all' : 'refuse-all'}`, undefined, {
          method: 'POST',
          silent: true,
        })
        toast(next ? 'Consentements accordés — en attente de synchronisation' : 'Consentements refusés — en attente de synchronisation', {
          icon: '⏳',
        })
        return
      }
      await api(`/api/portail/profile/consent/${next ? 'accept-all' : 'refuse-all'}`, { method: 'POST' })
      toast.success(next ? 'Les 4 consentements sont accordés' : 'Les 4 consentements sont refusés — données supprimées')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(null)
    }
  }

  if (!data) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4 pb-16" data-hpp-consent-page>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4 pb-16" data-hpp-consent-page>
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-6 w-6 text-primary" aria-hidden />
        <h1 className="text-xl font-bold sm:text-2xl">Consentements &amp; données personnelles</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Vous gardez le contrôle : chaque finalité est optionnelle, révocable à tout moment, et le refus ne
        retire aucune fonction du service.
      </p>

      {stale && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
          Hors ligne — dernières décisions connues (elles seront resynchronisées au retour du réseau)
        </div>
      )}

      {wizard && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              <span className="font-semibold">Bienvenue !</span> Choisissez vos consentements ci-dessous —
              entièrement optionnel, vous pouvez passer.
            </p>
            <Link href="/portail/home" className="shrink-0">
              <Button variant="ghost" size="sm" className="min-h-11 gap-1.5">
                <SkipForward className="h-4 w-4" aria-hidden /> Passer
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Texte de consentement (version {data.version})</CardTitle>
        </CardHeader>
        <CardContent>
          <ScrollArea className="max-h-40 overflow-hidden rounded-md border bg-muted/30 p-3 text-sm leading-relaxed text-muted-foreground">
            <div className="whitespace-pre-line pr-3">{data.text}</div>
          </ScrollArea>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Vos choix (par finalité)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          {data.consents.map((c, i) => {
            const st = statusOf(c)
            return (
              <div key={c.consentType}>
                {i > 0 && <Separator className="my-3" />}
                <div className="flex items-start justify-between gap-3 py-1">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Label htmlFor={`consent-${c.consentType}`} className="text-sm font-semibold">
                        {TITLES[c.consentType]}
                      </Label>
                      <Badge variant={st.variant} className="text-xs">
                        {st.label}
                      </Badge>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">{DESCRIPTIONS[c.consentType]}</p>
                  </div>
                  <div className="flex shrink-0 items-center pt-1">
                    {busy === c.consentType ? (
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="En cours" />
                    ) : (
                      <Switch
                        id={`consent-${c.consentType}`}
                        checked={c.granted && !c.revokedAt}
                        onCheckedChange={(v) => void toggle(c.consentType, v)}
                        aria-label={`Consentement ${TITLES[c.consentType]}`}
                      />
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button
          variant="outline"
          disabled={busy !== null}
          onClick={() => void all(false)}
          className="min-h-11 w-full sm:w-auto"
        >
          {busy === 'all-refuse' && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
          Tout refuser
        </Button>
        <Button
          disabled={busy !== null}
          onClick={() => void all(true)}
          className="min-h-11 w-full sm:w-auto"
        >
          {busy === 'all-accept' && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
          Tout accepter
        </Button>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Révoquer un consentement supprime immédiatement les données concernées (appareil, localisation,
        WhatsApp). Aucune donnée n&apos;est collectée tant que le consentement correspondant n&apos;est pas actif.
      </p>
    </div>
  )
}
