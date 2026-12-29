'use client'

/** /app — guide d'installation PWA (détection device + étapes iOS/Android). */
import { useEffect, useState } from 'react'
import { Smartphone, Share2, PlusSquare, Download, Chrome, MoreVertical } from 'lucide-react'

type Platform = 'ios' | 'android' | 'desktop'

export default function InstallGuidePage() {
  const [platform, setPlatform] = useState<Platform>('desktop')
  const [standalone, setStandalone] = useState(false)

  useEffect(() => {
    const detect = () => {
      const ua = navigator.userAgent
      if (/iPad|iPhone|iPod/.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua))) setPlatform('ios')
      else if (/Android/.test(ua)) setPlatform('android')
      setStandalone(window.matchMedia('(display-mode: standalone)').matches)
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
    const id = window.setTimeout(detect, 0)
    return () => window.clearTimeout(id)
  }, [])

  const steps =
    platform === 'ios'
      ? [
          { icon: Share2, text: "Ouvrez hpph.net dans Safari, puis touchez l'icône Partager." },
          { icon: PlusSquare, text: 'Choisissez « Sur l\'écran d\'accueil ».' },
          { icon: Smartphone, text: "Touchez « Ajouter ». L'application HPP apparaît sur votre écran d'accueil, en plein écran." },
        ]
      : platform === 'android'
        ? [
            { icon: Chrome, text: 'Ouvrez hpph.net dans Chrome.' },
            { icon: Download, text: "Touchez la bannière « Installer l'application » ou le menu ⋮ → « Installer l'application »." },
            { icon: Smartphone, text: "L'application HPP s'installe comme une application native." },
          ]
        : [
            { icon: Download, text: "Sur ordinateur, utilisez Chrome ou Edge puis cliquez sur l'icône d'installation dans la barre d'adresse." },
          ]

  return (
    <main className="min-h-screen bg-gradient-to-b from-[#06122B] to-[#0B5FFF] px-4 py-10">
      <div className="mx-auto max-w-md space-y-6">
        <header className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-lg">
            <span className="text-xl font-extrabold text-[#0B5FFF]">HPP</span>
          </div>
          <h1 className="text-2xl font-bold text-white">Installer l&apos;application</h1>
          <p className="mt-1 text-sm text-blue-100">HPP fonctionne comme une vraie application — hors ligne incluse.</p>
        </header>

        {standalone ? (
          <div className="rounded-2xl bg-white p-5 text-center shadow-xl">
            <Smartphone className="mx-auto h-8 w-8 text-green-600" aria-hidden />
            <p className="mt-2 font-semibold text-slate-900">Application déjà installée</p>
            <p className="text-sm text-slate-500">Vous utilisez déjà HPP en mode application.</p>
            <a href="/" className="mt-3 inline-block rounded-full bg-[#0B5FFF] px-5 py-2 font-semibold text-white">
              Ouvrir l&apos;accueil
            </a>
          </div>
        ) : (
          <div className="space-y-3">
            {steps.map((s, i) => (
              <div
                key={i}
                className={`hpp-fade-right hpp-delay-${Math.min(i + 1, 5)} flex items-start gap-3 rounded-2xl bg-white p-4 shadow-md`}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0B5FFF] text-sm font-bold text-white">
                  {i + 1}
                </span>
                <s.icon className="mt-0.5 h-5 w-5 shrink-0 text-[#0B5FFF]" aria-hidden />
                <p className="text-sm text-slate-700">{s.text}</p>
              </div>
            ))}
          </div>
        )}

        <p className="text-center text-xs text-blue-200">
          {platform === 'ios' ? 'Détecté : iPhone / iPad (iOS 16.4+ pour les notifications)' : platform === 'android' ? 'Détecté : Android' : 'Appareil de bureau détecté'} ·{' '}
          <a href="/" className="underline">
            accueil
          </a>
        </p>
      </div>
    </main>
  )
}
