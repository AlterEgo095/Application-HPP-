import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * 8K-B1 (P0-2) — page /offline : shell PWA statique précaché par le Service Worker.
 * En mode avion, toute navigation qui échoue au réseau est servie depuis ce shell
 * (fetch handler « navigate » du SW v4) — plus jamais la page d'erreur du navigateur.
 *
 * Contraintes : page 100 % statique et publique (aucune donnée de session, aucun
 * fetch, aucun composant dynamique) — elle peut être précachée sans risque et
 * servie hors ligne à tout utilisateur. Le precache résilient du SW v4 s'appuie
 * sur son existence (SHELL inclut '/offline').
 */

export const metadata: Metadata = {
  title: "Hors ligne",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-navy-900 px-4 text-center">
      <div className="relative mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-navy-500 shadow-[var(--shadow-elevation-3)]">
        <WifiOff className="h-8 w-8 text-white" aria-hidden />
        <span
          className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-[#E63946] ring-2 ring-navy-900"
          aria-hidden
        />
      </div>
      <h1 className="text-balance text-2xl font-bold tracking-tight text-white">
        Vous êtes hors ligne
      </h1>
      <p className="mt-2 max-w-sm text-balance text-sm leading-relaxed text-navy-200">
        Impossible de joindre hpph.net. Vérifiez votre connexion internet —
        vos données réapparaîtront dès le retour du réseau.
      </p>
      <Button
        asChild
        className="mt-8 bg-white font-semibold text-navy-900 hover:bg-navy-100 focus-visible:ring-white"
      >
        <a href="/">Réessayer</a>
      </Button>
      <p className="mt-10 text-xs text-navy-300">HPP Import &amp; Export · mode hors ligne</p>
    </main>
  );
}
