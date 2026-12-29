"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  FileCheck2,
  Globe2,
  LogIn,
  Package,
  Search,
  Smartphone,
  UserCheck,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { hppConfig } from "@/lib/hpp-config";
import { Reveal } from "./reveal";
import { HPPLogo } from "@/components/hpp/logo";

const company = hppConfig.company;

// 3 services vedette (décision landing premium) : import-export, fret aérien, fret maritime
const FEATURED_IDS = ["import-export", "fret-aerien", "fret-maritime"] as const;
const featuredServices = FEATURED_IDS.flatMap((id) => {
  const found = hppConfig.services.find((s) => s.id === id);
  return found ? [found] : [];
});

// 4 hubs internationaux (sans le siège de Kinshasa)
const HUB_IDS = ["chine", "dubai", "paris", "bruxelles"] as const;
const hubs = HUB_IDS.flatMap((id) => {
  const found = hppConfig.destinations.find((d) => d.id === id);
  return found ? [found] : [];
});

const WHY_POINTS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: UserCheck,
    title: "Un interlocuteur unique",
    text: "Un contact de proximité qui pilote l'ensemble de votre chaîne d'approvisionnement — du sourcing à la livraison.",
  },
  {
    icon: Search,
    title: "Sourcing vérifié",
    text: "Fournisseurs recherchés et vérifiés sur les marchés cibles, devis comparés et short-list présentée avant tout engagement.",
  },
  {
    icon: FileCheck2,
    title: "Dédouanement inclus",
    text: "Formalités douanières côté RDC prises en charge : dossier, droits et taxes, déclaration et suivi de la mainlevée.",
  },
  {
    icon: Package,
    title: "Suivi en ligne",
    text: "Expéditions, devis et documents suivis dans une seule application, à chaque étape du transport.",
  },
];

/**
 * Landing premium hpph.net — hero, services vedette, arguments, destinations,
 * parcours de commande et CTA finaux. Données 100% issues de hppConfig.
 */
export function LandingView() {
  return (
    <>
      {/* 1. Hero — logo + promesse + preuve */}
      <section className="relative overflow-hidden bg-navy-800 text-white">
        <div className="hpp-gradient-hero absolute inset-0" aria-hidden="true" />
        <div className="hpp-mesh-world absolute inset-0" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-navy-400/30 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-24 left-0 h-72 w-72 rounded-full bg-red-500/10 blur-3xl" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
          <div className="hpp-fade-up flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="inline-flex w-fit items-center gap-3 rounded-2xl hpp-white p-2.5 pr-5 shadow-elevation-2">
              <HPPLogo variant="mark" size={44} priority />
              <div className="leading-none">
                <p className="hpp-on-white text-sm font-bold tracking-tight text-gray-900">HPP Import-Export</p>
                <p className="hpp-on-white-muted mt-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-gray-500">
                  Global Logistics, Trusted Partners
                </p>
              </div>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-sm text-white/90 backdrop-blur-sm">
              <Globe2 className="size-4" aria-hidden="true" />
              Votre partenaire logistique entre la RDC et le monde
            </span>
          </div>

          <h1 className="hpp-fade-up hpp-delay-1 mt-12 max-w-3xl text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl md:text-6xl">
            {company.sloganFr}
          </h1>
          <p className="hpp-fade-up hpp-delay-1 mt-3 font-mono text-xs font-semibold uppercase tracking-[0.24em] text-red-300">
            Global Logistics, Trusted Partners
          </p>

          <p className="hpp-fade-up hpp-delay-2 mt-5 max-w-2xl text-base leading-relaxed text-white/75 md:text-lg">
            {company.presentation}
          </p>

          <div className="hpp-fade-up hpp-delay-3 mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/login"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full hpp-white hpp-on-white px-7 text-sm font-semibold text-gray-900 shadow-elevation-2 transition-all duration-200 hover:bg-gray-100 active:scale-[0.98]"
            >
              <LogIn className="size-4" aria-hidden="true" />
              Se connecter
            </Link>
            <Link
              href="/contact"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-white/40 bg-white/5 px-7 text-sm font-semibold text-white backdrop-blur-sm transition-all duration-200 hover:bg-white/15 active:scale-[0.98]"
            >
              Demander un devis
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <div
            className="hpp-fade-up hpp-delay-4 mt-10 flex flex-wrap items-center gap-2"
            aria-label="Hubs internationaux desservis"
          >
            {hubs.map((hub) => (
              <span
                key={hub.id}
                className="rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-sm text-white/90"
              >
                {hub.city}
              </span>
            ))}
          </div>

          <div className="hpp-fade-up hpp-delay-5 mt-12 grid grid-cols-3 gap-3 border-t border-white/15 pt-6">
            {[
              { value: '15+', label: 'pays desservis' },
              { value: '500+', label: 'colis par an' },
              { value: '24/7', label: 'suivi en ligne' },
            ].map((stat) => (
              <div key={stat.label}>
                <p className="text-2xl font-bold text-white sm:text-3xl">{stat.value}</p>
                <p className="mt-0.5 text-[11px] text-blue-100/70 sm:text-xs">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Services vedette */}
      <section className="bg-white py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-navy-500">
                Nos prestations
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 md:text-4xl">
                Trois services vedettes
              </h2>
              <p className="mt-3 max-w-2xl text-gray-600">{company.valueProp}</p>
            </div>
            <Link
              href="/services"
              className="inline-flex h-11 shrink-0 items-center gap-2 self-start rounded-full border border-gray-200 px-5 text-sm font-semibold text-navy-500 transition-all duration-200 hover:border-navy-500/40 hover:bg-navy-600/5 active:scale-[0.97] md:self-auto"
            >
              Voir tous nos services
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Reveal>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {featuredServices.map((service, index) => (
              <Reveal key={service.id} delay={index * 0.08} className="h-full">
                <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-elevation-1 transition-all duration-200 hover:border-gray-300 hover:shadow-elevation-2">
                  <div className="relative aspect-[4/3] overflow-hidden">
                    <Image
                      src={service.image}
                      alt={service.name}
                      width={800}
                      height={600}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-6">
                    <h3 className="text-lg font-semibold text-gray-900">{service.name}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-gray-600">{service.short}</p>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Pourquoi HPP */}
      <section className="bg-gray-50 py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-wide text-navy-500">
              Pourquoi HPP
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 md:text-4xl">
              Un seul partenaire pour toute votre chaîne
            </h2>
            <p className="mt-3 text-gray-600">{company.valueProp}</p>
          </Reveal>

          <div className="mt-8 flex flex-wrap gap-2">
            {company.domains.map((domain) => (
              <span
                key={domain}
                className="rounded-full border border-gray-200 bg-white px-4 py-1.5 text-sm text-gray-600"
              >
                {domain}
              </span>
            ))}
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
            {WHY_POINTS.map((point, index) => (
              <Reveal key={point.title} delay={index * 0.08} className="h-full">
                <div className="h-full rounded-2xl border border-gray-200 bg-white p-6 shadow-sm transition-shadow duration-200 hover:shadow-md">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-navy-500/10 text-navy-500">
                    <point.icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-semibold text-gray-900">{point.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">{point.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Destinations (section sombre) */}
      <section className="bg-[#0A1224] py-16 text-white md:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-wide text-red-300">
              Nos destinations
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">
              La RDC reliée aux grands flux du commerce mondial
            </h2>
            <p className="mt-3 text-white/70">
              Un réseau organisé entre Kinshasa et les principaux marchés d'approvisionnement de
              nos clients.
            </p>
          </Reveal>

          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {hppConfig.destinations.map((destination, index) => (
              <Reveal key={destination.id} delay={index * 0.06} className="h-full">
                <div className="h-full rounded-2xl border border-white/10 bg-white/5 p-6 transition-colors duration-200 hover:bg-white/10">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-lg font-semibold">{destination.city}</h3>
                    {destination.id === "kinshasa" && (
                      <span className="shrink-0 rounded-full bg-red-500/15 px-3 py-1 text-xs font-semibold text-red-300">
                        Siège
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-white/50">{destination.country}</p>
                  <p className="mt-3 text-sm leading-relaxed text-white/80">{destination.role}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Comment ça marche */}
      <section className="bg-white py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-wide text-navy-500">
              Comment ça marche
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 md:text-4xl">
              De la prise de contact à la livraison
            </h2>
            <p className="mt-3 text-gray-600">
              Sept étapes, un seul interlocuteur : vous savez toujours où en est votre dossier.
            </p>
          </Reveal>

          <ol className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {hppConfig.process.map((step, index) => (
              <li key={step.step} className="flex h-full items-start gap-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-elevation-1">
                <Reveal delay={index * 0.05} className="contents">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-navy-500 text-sm font-bold text-white">
                    {step.step}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">{step.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-gray-600">{step.desc}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 6. CTA finale */}
      <section className="hpp-gradient-navy py-16 text-white md:py-20">
        <div className="mx-auto max-w-6xl px-4 text-center sm:px-6">
          <Reveal>
            <h2 className="text-3xl font-bold tracking-tight md:text-4xl">
              Prêt à expédier avec HPP ?
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-white/85">
              Un seul partenaire pour toute votre chaîne d'approvisionnement — du sourcing à la
              livraison, dédouanement inclus.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/register"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-navy-700 shadow-elevation-2 transition-all duration-200 hover:bg-gray-50 active:scale-[0.97]"
              >
                <UserPlus className="size-4" aria-hidden="true" />
                Créer un accès client
              </Link>
              <Link
                href="/login"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-white/50 bg-white/10 px-6 text-sm font-semibold text-white transition-all duration-200 hover:bg-white/20 active:scale-[0.97]"
              >
                <LogIn className="size-4" aria-hidden="true" />
                Se connecter
              </Link>
              <Link
                href="/app"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-white/60 px-6 text-sm font-semibold text-white transition-all duration-200 hover:bg-white/10 active:scale-[0.97]"
              >
                <Smartphone className="size-4" aria-hidden="true" />
                Installer l'application
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
