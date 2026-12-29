import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Package, Users } from "lucide-react";
import { getSession } from "@/lib/hpp-auth";
import { HPPLogo } from "@/components/hpp/logo";
import { ThemeToggle } from "@/components/hpp/theme-toggle";

/**
 * hpph.net/ — point d'entrée de l'APPLICATION (pas une vitrine marketing).
 *
 * Règle 8J-fix : qr.hpph.net = vitrine marketing (ne pas dupliquer) ;
 * hpph.net = application → cette page ne fait qu'orienter vers /login.
 *
 * - Session CLIENT active  → /portail/home
 * - Session STAFF active   → /gestion/dashboard
 * - Sinon                  → page d'entrée minimaliste (2 cartes + lien vitrine)
 */

export const metadata: Metadata = {
  title: { absolute: "HPP Import & Export — Espace client & espace équipe" },
  description:
    "Accédez à votre espace HPP : suivi de colis, devis, factures et documents pour les clients ; CRM, expéditions, conteneurs et gestion pour l'équipe HPP.",
  alternates: { canonical: "/" },
};

// SEO : identité de l'entreprise (facts, aucun contenu marketing — la vitrine est qr.hpph.net)
const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "HPP Import-Export",
  url: "https://hpph.net",
  telephone: ["+243813365787", "+243999595488"],
  address: {
    "@type": "PostalAddress",
    addressLocality: "Limete, Kinshasa",
    addressCountry: "CD",
  },
};

const SPACES = [
  {
    id: "client",
    href: "/login?tab=client",
    testId: "entry-client-card",
    icon: Package,
    title: "Espace Client",
    description: "Suivez vos colis en temps réel, gérez vos devis, factures et documents.",
    primary: true,
  },
  {
    id: "staff",
    href: "/login?tab=staff",
    testId: "entry-staff-card",
    icon: Users,
    title: "Espace Équipe HPP",
    description: "CRM, expéditions, conteneurs, factures, audit, assistant IA.",
    primary: false,
  },
] as const;

export default async function HomePage() {
  // Redirection automatique si une session est déjà active (Server Component).
  if (await getSession("PORTAIL")) redirect("/portail/home");
  if (await getSession("GESTION")) redirect("/gestion/dashboard");

  return (
    <main className="hpp-entry-bg relative flex min-h-screen flex-col text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />

      {/* Barre minimale : thème clair/sombre */}
      <header className="relative z-10 flex justify-end px-3 pt-3 sm:px-6 sm:pt-5">
        <ThemeToggle />
      </header>

      <section
        aria-labelledby="entry-title"
        className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6"
      >
        <div className="hpp-fade-up w-full max-w-3xl text-center">
          <div className="inline-flex hpp-white rounded-3xl p-3 shadow-elevation-2">
            <HPPLogo variant="mark" priority className="size-[72px] rounded-2xl sm:size-24" />
          </div>

          <h1
            id="entry-title"
            className="mt-6 text-4xl font-bold leading-[1.1] tracking-[-0.02em] text-navy-800 sm:text-[44px]"
          >
            HPP Import &amp; Export
          </h1>
          <p className="mt-3 text-base text-gray-500 sm:text-lg dark:text-gray-400">
            Global Logistics, Trusted Partners
          </p>

          {/* Deux espaces — toute la carte est cliquable, accès /login en 1 clic */}
          <div className="hpp-delay-1 mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {SPACES.map((space) => {
              const Icon = space.icon;
              return (
                <Link
                  key={space.id}
                  href={space.href}
                  data-testid={space.testId}
                  className="group flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-6 text-left shadow-elevation-1 transition-[border-color,box-shadow] duration-200 hover:border-navy-500 hover:shadow-elevation-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-500 focus-visible:ring-offset-2 motion-safe:transition-[border-color,box-shadow,transform] motion-safe:hover:-translate-y-0.5 motion-reduce:transition-none sm:p-7"
                >
                  <span className="inline-flex size-12 items-center justify-center rounded-xl bg-navy-500/10">
                    <Icon className="size-8 text-navy-500" aria-hidden="true" />
                  </span>
                  <span className="block space-y-1.5">
                    <span className="block text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-100">
                      {space.title}
                    </span>
                    <span className="block text-sm leading-relaxed text-gray-600 dark:text-gray-400">
                      {space.description}
                    </span>
                  </span>
                  <span
                    className={
                      space.primary
                        ? "mt-auto inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-navy-500 px-5 text-sm font-semibold text-white shadow-elevation-1 transition-colors group-hover:bg-navy-600"
                        : "mt-auto inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-navy-500 px-5 text-sm font-semibold text-navy-600 transition-colors group-hover:bg-navy-500/10 dark:border-navy-300 dark:text-navy-200"
                    }
                  >
                    Se connecter
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </span>
                </Link>
              );
            })}
          </div>

          {/* Lien discret vers la vitrine marketing (domaine séparé, nouvel onglet) */}
          <a
            href="https://qr.hpph.net"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="entry-qr-link"
            className="hpp-delay-2 mt-8 inline-flex items-center gap-1.5 text-sm text-gray-500 underline-offset-4 hover:text-navy-600 hover:underline dark:text-gray-400 dark:hover:text-gray-200"
          >
            Découvrir notre entreprise
            <ArrowRight className="size-3.5" aria-hidden="true" />
            <span className="sr-only"> (s&apos;ouvre dans un nouvel onglet)</span>
          </a>
        </div>
      </section>

      <footer className="relative z-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pb-6 text-xs text-gray-500 dark:text-gray-400">
        <Link href="/legal" className="rounded underline-offset-4 hover:text-navy-600 hover:underline dark:hover:text-gray-200">
          Mentions légales
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/contact" className="rounded underline-offset-4 hover:text-navy-600 hover:underline dark:hover:text-gray-200">
          Contact
        </Link>
        <span aria-hidden="true">·</span>
        <span>© 2026 HPP</span>
      </footer>
    </main>
  );
}
