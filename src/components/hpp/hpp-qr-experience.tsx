"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, useReducedMotion } from "framer-motion";
import {
  Globe2, ShoppingCart, Search, Plane, Ship, Container, Package, FileCheck2,
  Car, PlaneTakeoff, Phone, MessageCircle, MapPin, Download, ArrowRight,
  CheckCircle2, AlertCircle, Loader2, FileText, Contact, Sparkles, Menu, X,
  Plus, Minus, ChevronRight, ShieldCheck, Anchor, Route,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { hppConfig } from "@/lib/hpp-config";
import { track, detectQrSource, type TrackEventName } from "@/lib/tracking";

/* ----------------------------- helpers ----------------------------- */

const SERVICE_ICONS: Record<string, typeof Globe2> = {
  "import-export": Globe2, "achat-appro": ShoppingCart, sourcing: Search,
  "fret-aerien": Plane, "fret-maritime": Ship, groupage: Container,
  "expedition-colis": Package, dedouanement: FileCheck2, vehicules: Car,
  "voyages-affaires": PlaneTakeoff,
};

function trackClick(name: TrackEventName, target?: string) {
  track({ event: name, source: detectQrSource() ?? undefined, target });
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function SectionHeading({ eyebrow, title, intro, light }: { eyebrow?: string; title: string; intro?: string; light?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={{ opacity: 0, y: reduce ? 0 : 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className={`mx-auto max-w-3xl text-center ${light ? "text-white" : ""}`}
    >
      {eyebrow && (
        <div className={`mb-3 flex items-center justify-center gap-2 ${light ? "text-hpp-red" : "text-hpp-red"}`}>
          <span className="h-px w-8 bg-hpp-red/60" />
          <span className="text-xs font-semibold uppercase tracking-[0.18em]">{eyebrow}</span>
          <span className="h-px w-8 bg-hpp-red/60" />
        </div>
      )}
      <h2 className={`break-words text-3xl font-bold sm:text-4xl hpp-text-balance ${light ? "text-white" : "text-hpp-navy"}`}>{title}</h2>
      {intro && <p className={`mt-4 text-base sm:text-lg ${light ? "text-white/75" : "text-muted-foreground"}`}>{intro}</p>}
    </motion.div>
  );
}

/* ----------------------------- Header ----------------------------- */

const NAV = [
  { id: "services", label: "Services" },
  { id: "destinations", label: "Destinations" },
  { id: "processus", label: "Comment ça marche" },
  { id: "contact", label: "Contact" },
];

function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header className={`sticky top-0 z-50 w-full border-b transition-all ${scrolled ? "border-border bg-white/90 backdrop-blur-md hpp-shadow-soft" : "border-transparent bg-white/80 backdrop-blur-sm"}`}>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <button onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex items-center gap-3" aria-label="HPP Import-Export — accueil">
          <Image src="/hpp-logo.jpg" alt="Logo HPP Import-Export" width={90} height={58} className="h-9 w-auto object-contain" priority />
          <span className="hidden flex-col leading-tight sm:flex">
            <span className="text-sm font-bold text-hpp-navy">HPP Import-Export</span>
            <span className="text-[10px] text-muted-foreground">Harmonie Pick and Pay</span>
          </span>
        </button>
        <nav className="hidden items-center gap-7 md:flex" aria-label="Navigation principale">
          {NAV.map((n) => (
            <button key={n.id} onClick={() => scrollToId(n.id)} className="text-sm font-medium text-foreground/75 transition-colors hover:text-hpp-navy">{n.label}</button>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Button asChild size="sm" className="bg-hpp-red text-white hover:bg-hpp-red-dark hpp-shadow-glow">
            <a href="#devis" onClick={(e) => { e.preventDefault(); scrollToId("devis"); trackClick("cta_devis"); }}>
              Demander un devis <ArrowRight className="size-4" />
            </a>
          </Button>
          <Button variant="ghost" size="icon" className="md:hidden" aria-label="Menu" onClick={() => setMenuOpen((v) => !v)}>
            {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
        </div>
      </div>
      {menuOpen && (
        <nav className="border-t border-border bg-white md:hidden" aria-label="Navigation mobile">
          <div className="mx-auto flex max-w-6xl flex-col px-4 py-1">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => { setMenuOpen(false); scrollToId(n.id); }} className="py-2.5 text-left text-sm font-medium text-foreground/80 hover:text-hpp-navy">{n.label}</button>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}

/* ----------------------------- Hero ----------------------------- */

function Hero() {
  const reduce = useReducedMotion();
  return (
    <section className="relative overflow-hidden hpp-gradient-hero text-white">
      <div className="absolute inset-0 hpp-mesh-world opacity-90" aria-hidden />
      <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <motion.div initial={{ opacity: 0, y: reduce ? 0 : 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="lg:col-span-7">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm">
              <Sparkles className="size-3.5 text-hpp-red" /> Global Logistics, Trusted Partners
            </div>
            <h1 className="text-4xl font-bold leading-[1.07] tracking-tight sm:text-5xl lg:text-6xl hpp-text-balance">
              Votre partenaire,<br />
              <span className="text-hpp-red">vos opportunités</span> mondiales
            </h1>
            <p className="mt-5 max-w-xl text-base text-white/80 sm:text-lg hpp-text-balance">
              {hppConfig.company.presentation}
            </p>
            <p className="mt-3 max-w-xl text-base font-medium text-white sm:text-lg">
              {hppConfig.company.valueProp}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild size="lg" className="bg-hpp-red text-white hover:bg-hpp-red-dark hpp-shadow-glow">
                <a href="#devis" onClick={(e) => { e.preventDefault(); scrollToId("devis"); trackClick("cta_devis"); }}>
                  Demander un devis <ArrowRight className="size-4" />
                </a>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-white/25 bg-white/5 text-white backdrop-blur-sm hover:bg-white/15 hover:text-white">
                <a href="#contact" onClick={(e) => { e.preventDefault(); scrollToId("contact"); trackClick("cta_contact"); }}>
                  Contacter HPP
                </a>
              </Button>
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/70">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-4 text-hpp-red" /> Offre intégrée de bout en bout</span>
              <span className="inline-flex items-center gap-1.5"><Route className="size-4 text-hpp-red" /> 10 services logistiques</span>
              <span className="inline-flex items-center gap-1.5"><Anchor className="size-4 text-hpp-red" /> 5 hubs internationaux</span>
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, scale: reduce ? 1 : 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, delay: 0.15 }} className="lg:col-span-5 min-w-0">
            <div className="max-w-full rounded-2xl border border-white/15 bg-white/8 p-4 backdrop-blur-md hpp-shadow-lift sm:p-6">
              <div className="flex items-center justify-center rounded-xl bg-white/95 p-4 sm:p-5">
                <Image src="/hpp-logo.jpg" alt="Logo officiel HPP Import-Export" width={440} height={285} className="h-auto w-full max-w-[220px] object-contain sm:max-w-[280px]" priority />
              </div>
              <p className="mt-4 text-center text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Destinations desservies</p>
              <div className="mt-3 grid grid-cols-5 gap-1.5">
                {hppConfig.destinations.map((d) => (
                  <div key={d.id} className="flex min-w-0 flex-col items-center gap-1 rounded-lg bg-white/8 py-2">
                    <span className="text-base leading-none sm:text-lg" aria-hidden>{d.flag}</span>
                    <span className="truncate text-[8px] font-medium text-white/80 sm:text-[9px]">{d.city.split(",")[0].split(" ")[0]}</span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-center text-[11px] text-white/55">
                Base opérationnelle : {hppConfig.company.baseCity}, {hppConfig.company.baseCountry}
              </p>
            </div>
          </motion.div>
        </div>
      </div>
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-hpp-red/60 to-transparent" aria-hidden />
    </section>
  );
}

/* ----------------------------- À propos ----------------------------- */

function About() {
  const c = hppConfig.company;
  return (
    <section id="apropos" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
      <SectionHeading eyebrow="À propos de HPP" title="Un intégrateur logistique au service des opérateurs congolais" />
      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 text-sm leading-relaxed text-foreground/80 lg:col-span-2">
          <p>{c.presentation}</p>
          <p>HPP Import-Export se positionne comme un <strong className="text-hpp-navy">partenaire logistique intégré</strong> pour les opérateurs économiques congolais qui souhaitent s’approvisionner à l’étranger sans avoir à maîtriser eux-mêmes la complexité du commerce transcontinental — sourcing, négociation, fret, groupage, dédouanement et livraison.</p>
          <p>La proposition de valeur repose sur quatre promesses : un <strong className="text-hpp-navy">interlocuteur unique</strong> pour l’ensemble de la chaîne d’approvisionnement, un <strong className="text-hpp-navy">accès organisé</strong> aux grandes places marchandes, une <strong className="text-hpp-navy">maîtrise du dédouanement</strong> côté RDC, et un <strong className="text-hpp-navy">accompagnement humain</strong> étendu aux voyages d’affaires.</p>
        </div>
        <Card className="hpp-gradient-navy border-0 text-white hpp-shadow-lift">
          <CardHeader>
            <CardTitle className="text-lg text-white">Repères institutionnels</CardTitle>
            <CardDescription className="text-white/70">Informations issues des supports HPP</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            {[
              ["Dénomination", c.name],
              ["Acronyme", c.acronymMeaning],
              ["Base", `${c.baseCity}, ${c.baseCountry}`],
              ["Direction", c.director],
              ["Slogan", c.tagline],
            ].map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-3 border-b border-white/10 pb-2 last:border-0 last:pb-0">
                <span className="text-white/60">{k}</span>
                <span className="text-right font-medium text-white">{v}</span>
              </div>
            ))}
            <p className="pt-1 text-[11px] text-white/50">Informations institutionnelles en cours de validation finale par la direction.</p>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

/* ----------------------------- Services ----------------------------- */

function Services({ onRequestService }: { onRequestService: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section id="services" className="bg-hpp-gray-light py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Nos services" title="Une offre logistique intégrée de bout en bout" intro="Du sourcing à la livraison, dédouanement inclus. Chaque service est coordonné par HPP pour sécuriser votre chaîne d’approvisionnement." />
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {hppConfig.services.map((s) => {
            const Icon = SERVICE_ICONS[s.id] ?? Globe2;
            const isOpen = open === s.id;
            return (
              <motion.article key={s.id} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.4 }}
                className={`group flex flex-col overflow-hidden rounded-2xl border bg-white transition-all hover:-translate-y-1 hover:hpp-shadow-lift ${isOpen ? "hpp-shadow-lift border-hpp-blue/40" : "border-border hpp-shadow-soft"}`}>
                <div className="relative aspect-[16/9] overflow-hidden">
                  <Image src={s.image} alt={s.name} fill unoptimized
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                    className="object-cover transition-transform duration-500 ease-out group-hover:scale-105" />
                  <div className="absolute inset-0 bg-gradient-to-t from-hpp-navy-dark/75 via-hpp-navy-dark/10 to-transparent" aria-hidden />
                  <div className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-hpp-navy hpp-shadow-soft backdrop-blur-sm">
                    <Icon className="size-3.5" /> Service HPP
                  </div>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="text-base font-bold leading-snug text-hpp-navy">{s.name}</h3>
                  <p className="mt-1.5 text-sm text-muted-foreground">{s.short}</p>
                  {isOpen && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.28 }} className="mt-3 overflow-hidden">
                      <p className="text-sm leading-relaxed text-foreground/80">{s.long}</p>
                      <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-hpp-navy">Prestations incluses</p>
                      <ul className="mt-2 grid gap-1.5">
                        {s.included.map((it) => (
                          <li key={it} className="flex items-start gap-2 text-sm text-foreground/80"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-hpp-red" /> {it}</li>
                        ))}
                      </ul>
                      <p className="mt-3 text-xs text-muted-foreground"><span className="font-medium text-hpp-navy">Clientèle :</span> {s.profile}</p>
                    </motion.div>
                  )}
                  <div className="mt-auto flex gap-2 pt-5">
                    <Button variant="outline" size="sm" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}
                      className="flex-1 border-hpp-navy/20 text-hpp-navy hover:bg-hpp-navy hover:text-white">
                      {isOpen ? (<><Minus className="size-4" /> Masquer</>) : (<><Plus className="size-4" /> Découvrir</>)}
                    </Button>
                    <Button onClick={() => onRequestService(s.id)} size="sm" className="flex-1 bg-hpp-red text-white hover:bg-hpp-red-dark">
                      Devis <ChevronRight className="size-4" />
                    </Button>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
        <p className="mx-auto mt-8 max-w-3xl text-center text-xs text-muted-foreground">
          Visuels illustratifs des prestations logistiques. Les photographies ne représentent pas nécessairement les installations de HPP.
        </p>
      </div>
    </section>
  );
}

/* ----------------------------- Destinations ----------------------------- */

function Destinations() {
  const base = hppConfig.destinations.find((d) => d.id === "kinshasa")!;
  const hubs = hppConfig.destinations.filter((d) => d.id !== "kinshasa");
  return (
    <section id="destinations" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
      <SectionHeading eyebrow="Destinations" title="Un réseau d’approvisionnement et de transit" intro="Une base opérationnelle à Kinshasa et des relais d’approvisionnement sur les grandes places marchandes mondiales." />
      <div className="mt-10 grid gap-6 lg:grid-cols-12">
        {/* Base opérationnelle */}
        <motion.div initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.4 }} className="lg:col-span-5">
          <Card className="h-full hpp-gradient-navy border-0 text-white hpp-shadow-lift">
            <CardHeader>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-hpp-red">
                <Anchor className="size-4" /> Base opérationnelle
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-3">
                <span className="text-4xl" aria-hidden>{base.flag}</span>
                <div>
                  <CardTitle className="text-2xl text-white">{base.city}</CardTitle>
                  <p className="text-sm text-white/70">{base.country}</p>
                </div>
              </div>
              <p className="mt-4 text-sm text-white/85">{base.role}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {base.services.map((s) => (
                  <span key={s} className="rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90">{s}</span>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>
        {/* Hubs */}
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
          {hubs.map((d, i) => (
            <motion.div key={d.id} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.35, delay: i * 0.05 }}>
              <Card className="h-full hover:-translate-y-0.5 hover:hpp-shadow-soft transition-all">
                <CardContent className="p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl" aria-hidden>{d.flag}</span>
                      <div>
                        <CardTitle className="text-base text-hpp-navy">{d.city}</CardTitle>
                        <p className="text-xs text-muted-foreground">{d.country}</p>
                      </div>
                    </div>
                    <span className="rounded-full bg-hpp-navy/8 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-hpp-navy">
                      {d.id === "dubai" ? "Transit" : d.id === "chine" ? "Approvisionnement" : "Approvisionnement"}
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-foreground/75">{d.role}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {d.services.map((s) => (
                      <span key={s} className="rounded-md bg-hpp-gray-light px-2 py-0.5 text-[11px] font-medium text-hpp-navy">{s}</span>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
      </div>
      <p className="mx-auto mt-6 max-w-3xl text-center text-xs text-muted-foreground">
        Statut juridique exact des relais à l’étranger (bureau propre, correspondant, partenaire) à confirmer par la direction.
      </p>
    </section>
  );
}

/* ----------------------------- Process ----------------------------- */

function Process() {
  return (
    <section id="processus" className="hpp-gradient-navy py-16 text-white sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading light eyebrow="Comment ça marche" title="Travailler avec HPP en 7 étapes" intro="Un parcours simple, transparent et accompagné. Les délais et prix sont communiqués sur devis." />
        <div className="relative mt-12">
          <div className="absolute left-4 top-0 hidden h-full w-px bg-white/15 lg:left-0 lg:right-0 lg:top-1/2 lg:h-px lg:w-full lg:bg-gradient-to-r lg:from-transparent lg:via-white/20 lg:to-transparent" aria-hidden />
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {hppConfig.process.map((p, i) => (
              <motion.li key={p.step} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.35, delay: i * 0.05 }} className="relative rounded-xl border border-white/10 bg-white/5 p-5 backdrop-blur-sm hover:border-hpp-red/40 transition-colors">
                <div className="mb-3 flex size-9 items-center justify-center rounded-full bg-hpp-red text-sm font-bold text-white hpp-shadow-glow">{p.step}</div>
                <h3 className="text-base font-semibold text-white">{p.title}</h3>
                <p className="mt-1.5 text-sm text-white/70">{p.desc}</p>
              </motion.li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------- Contact ----------------------------- */

function ContactCard({ icon: Icon, label, value, href, ctaLabel, external, onTrack }: {
  icon: typeof Phone; label: string; value: React.ReactNode; href?: string | null;
  ctaLabel: string; external?: boolean; onTrack?: () => void;
}) {
  return (
    <Card className="h-full hover:-translate-y-0.5 hover:hpp-shadow-soft transition-all">
      <CardContent className="flex flex-col gap-3 p-5">
        <div className="flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-lg bg-hpp-navy/8 text-hpp-navy"><Icon className="size-5" /></div>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className="truncate text-sm font-semibold text-hpp-navy">{value}</p>
          </div>
        </div>
        {href ? (
          <Button asChild size="sm" className="mt-1 w-full bg-hpp-navy text-white hover:bg-hpp-navy-dark" onClick={onTrack}>
            <a href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>{ctaLabel}</a>
          </Button>
        ) : (
          <Button size="sm" disabled className="mt-1 w-full cursor-not-allowed opacity-60">{ctaLabel}</Button>
        )}
      </CardContent>
    </Card>
  );
}

function ContactSection() {
  const { phones, whatsapp, address } = hppConfig;
  return (
    <section id="contact" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
      <SectionHeading eyebrow="Contact" title="Parlons de votre projet" intro="Plusieurs moyens de nous joindre directement. Notre équipe vous répond dans les meilleurs délais." />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <ContactCard icon={Phone} label="Téléphone (RDC)" value={phones[0].display} href={`tel:${phones[0].tel}`} ctaLabel="Appeler" onTrack={() => trackClick("phone_click", phones[0].id)} />
        <ContactCard icon={MessageCircle} label="WhatsApp Business" value={whatsapp.display} href={whatsapp.waMe} ctaLabel="Discuter sur WhatsApp" external onTrack={() => trackClick("whatsapp_click")} />
        <ContactCard icon={MessageCircle} label="Téléphone (RDC)" value={phones[1].display} href={`tel:${phones[1].tel}`} ctaLabel="Appeler" onTrack={() => trackClick("phone_click", phones[1].id)} />
        <ContactCard icon={MapPin} label="Adresse" value={address.commune} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.mapQuery)}`} ctaLabel="Voir sur la carte" external onTrack={() => trackClick("destination_click", "address")} />
      </div>
      <p className="mx-auto mt-6 max-w-2xl text-center text-xs text-muted-foreground">
        Coordonnées issues des supports officiels HPP — en cours de validation finale par la direction. Pour une demande détaillée, utilisez le <a href="#devis" onClick={(e) => { e.preventDefault(); scrollToId("devis"); }} className="font-medium text-hpp-navy underline">formulaire de devis</a>.
      </p>
    </section>
  );
}

/* ----------------------------- Ressources ----------------------------- */

function buildVCard(): string {
  const c = hppConfig;
  const lines = [
    "BEGIN:VCARD", "VERSION:3.0",
    `N:${c.company.name};;;;`, `FN:${c.company.name}`, `ORG:${c.company.name}`,
    "TITLE:Intégrateur logistique international",
  ];
  c.phones.forEach((p) => lines.push(`TEL;TYPE=VOICE:${p.tel}`));
  lines.push(`TEL;TYPE=CELL:${c.whatsapp.e164}`);
  lines.push(`ADR;TYPE=WORK:;;;Limete;Kinshasa;;République Démocratique du Congo`);
  lines.push(`NOTE:${c.company.tagline} — Coordonnées issues des supports HPP, en cours de validation.`);
  lines.push("END:VCARD");
  return lines.join("\r\n");
}

function Resources() {
  const { toast } = useToast();
  const c = hppConfig;
  const downloadVCard = () => {
    try {
      const blob = new Blob([buildVCard()], { type: "text/vcard;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "hpp-import-export.vcf";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      trackClick("vcard_download");
      toast({ title: "Contact enregistré", description: "La fiche HPP a été ajoutée à votre carnet d’adresses." });
    } catch {
      toast({ title: "Erreur", description: "Impossible de générer la fiche de contact.", variant: "destructive" });
    }
  };
  return (
    <section className="bg-hpp-gray-light py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Ressources" title="Brochure & fiche de contact" intro="Téléchargez la présentation institutionnelle et enregistrez le contact HPP en un geste." />
        <div className="mx-auto mt-10 grid max-w-3xl gap-4 sm:grid-cols-2">
          <Card className="hover:hpp-shadow-soft transition-all">
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-hpp-navy/8 text-hpp-navy"><FileText className="size-6" /></div>
              <CardTitle className="text-base text-hpp-navy">Brochure officielle</CardTitle>
              <p className="text-sm text-muted-foreground">Présentation institutionnelle PDF.</p>
              {c.brochure.available ? (
                <Button asChild size="sm" className="bg-hpp-navy text-white hover:bg-hpp-navy-dark">
                  <a href={c.brochure.path} download onClick={() => trackClick("brochure_download")}><Download className="size-4" /> Télécharger</a>
                </Button>
              ) : (
                <Button size="sm" disabled className="cursor-not-allowed opacity-60">Bientôt disponible</Button>
              )}
              <p className="text-xs text-muted-foreground">Document à valider par la direction.</p>
            </CardContent>
          </Card>
          <Card className="hover:hpp-shadow-soft transition-all">
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-hpp-red/10 text-hpp-red"><Contact className="size-6" /></div>
              <CardTitle className="text-base text-hpp-navy">Fiche de contact (vCard)</CardTitle>
              <p className="text-sm text-muted-foreground">Enregistrez HPP dans votre carnet d’adresses.</p>
              <Button size="sm" onClick={downloadVCard} className="bg-hpp-red text-white hover:bg-hpp-red-dark">
                <Download className="size-4" /> Enregistrer le contact
              </Button>
              <p className="text-xs text-muted-foreground">Téléphones et commune de Limete (Kinshasa).</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------- Formulaire de devis ----------------------------- */

const quoteSchema = z.object({
  name: z.string().min(2, "Indiquez votre nom (2 caractères minimum)."),
  contact: z.string().min(5, "Indiquez un téléphone ou WhatsApp."),
  email: z.string().max(120).email("Adresse e-mail invalide.").or(z.literal("")).optional(),
  service: z.string().min(1, "Sélectionnez un service."),
  origin: z.string().max(120).optional().or(z.literal("")),
  destination: z.string().max(120).optional().or(z.literal("")),
  message: z.string().max(2000, "2000 caractères maximum.").optional().or(z.literal("")),
  consent: z.literal(true, { message: "Veuillez accepter la politique de confidentialité." }),
  company_website: z.string().max(200).optional().or(z.literal("")),
});
type QuoteValues = z.infer<typeof quoteSchema>;

function QuoteForm({ selectedService }: { selectedService: string | null }) {
  const { toast } = useToast();
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [serverError, setServerError] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors }, reset, setValue } = useForm<QuoteValues>({
    resolver: zodResolver(quoteSchema), defaultValues: { service: selectedService ?? "" },
  });
  useEffect(() => {
    if (selectedService) setValue("service", selectedService, { shouldValidate: false });
  }, [selectedService, setValue]);

  const onSubmit = async (data: QuoteValues) => {
    setStatus("submitting"); setServerError(null); trackClick("quote_start");
    try {
      const res = await fetch("/api/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      const json = await res.json();
      if (res.ok && json.accepted) {
        setReference(json.reference ?? null); setStatus("success"); trackClick("quote_submit_success");
        toast({ title: "Demande envoyée", description: json.message ?? "Votre demande a été reçue." }); reset();
      } else if (res.status === 429) {
        setStatus("error"); setServerError(json.error ?? "Trop de demandes. Réessayez plus tard."); trackClick("quote_submit_error");
      } else {
        setStatus("error"); setServerError(json.error ?? "Une erreur est survenue. Merci de réessayer."); trackClick("quote_submit_error");
      }
    } catch {
      setStatus("error"); setServerError("Connexion impossible. Vérifiez votre réseau ou contactez-nous directement."); trackClick("quote_submit_error");
    }
  };

  return (
    <section id="devis" className="mx-auto max-w-3xl px-4 py-16 sm:px-6 sm:py-20">
      <SectionHeading eyebrow="Demander un devis" title="Initiez votre demande commerciale" intro="Quelques informations suffisent pour démarrer. Notre équipe revient vers vous avec une cotation." />
      {status === "success" ? (
        <Card className="mt-8 border-hpp-navy/20 hpp-shadow-lift">
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-hpp-navy/10 text-hpp-navy"><CheckCircle2 className="size-7" /></div>
            <h3 className="text-xl font-bold text-hpp-navy">Demande bien reçue</h3>
            <p className="max-w-md text-sm text-muted-foreground">
              Merci. Votre demande a été enregistrée sous la référence <span className="font-mono font-semibold text-hpp-navy">{reference}</span>. Notre équipe reviendra vers vous dans les meilleurs délais.
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-3">
              <Button asChild className="bg-hpp-red text-white hover:bg-hpp-red-dark">
                <a href={hppConfig.whatsapp.waMe} target="_blank" rel="noopener noreferrer" onClick={() => trackClick("whatsapp_click")}><MessageCircle className="size-4" /> Suivre sur WhatsApp</a>
              </Button>
              <Button variant="outline" onClick={() => setStatus("idle")}>Nouvelle demande</Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4" noValidate>
          <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" {...register("company_website")} className="absolute left-[-9999px] h-0 w-0 opacity-0" aria-label="champ anti-spam (ne pas remplir)" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="name">Nom / raison sociale <span className="text-hpp-red">*</span></Label>
              <Input id="name" autoComplete="organization" {...register("name")} aria-invalid={!!errors.name} />
              {errors.name && <p className="text-xs text-hpp-red">{errors.name.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact">Téléphone / WhatsApp <span className="text-hpp-red">*</span></Label>
              <Input id="contact" autoComplete="tel" inputMode="tel" placeholder="+243 ..." {...register("contact")} aria-invalid={!!errors.contact} />
              {errors.contact && <p className="text-xs text-hpp-red">{errors.contact.message}</p>}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail (optionnel)</Label>
              <Input id="email" type="email" autoComplete="email" {...register("email")} aria-invalid={!!errors.email} />
              {errors.email && <p className="text-xs text-hpp-red">{errors.email.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="service">Service recherché <span className="text-hpp-red">*</span></Label>
              <select id="service" {...register("service")} aria-invalid={!!errors.service} defaultValue={selectedService ?? ""}
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus:ring-2 focus:ring-ring/50 focus:outline-none">
                <option value="">— Choisir —</option>
                {hppConfig.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="autre">Autre / à définir</option>
              </select>
              {errors.service && <p className="text-xs text-hpp-red">{errors.service.message}</p>}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="origin">Origine (optionnel)</Label>
              <Input id="origin" placeholder="Chine, Dubaï, Paris, Bruxelles..." {...register("origin")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="destination">Destination (optionnel)</Label>
              <Input id="destination" placeholder="Kinshasa..." {...register("destination")} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="message">Description du besoin (optionnel)</Label>
            <Textarea id="message" rows={4} maxLength={2000} {...register("message")} />
          </div>
          <div className="flex items-start gap-2">
            <input id="consent" type="checkbox" {...register("consent")} aria-invalid={!!errors.consent} className="mt-0.5 size-4 rounded border-input accent-[#15315E]" />
            <label htmlFor="consent" className="text-xs text-muted-foreground">
              J’accepte que les informations transmises soient utilisées par HPP Import-Export pour traiter ma demande de devis, conformément à la politique de confidentialité (en cours de formalisation).
            </label>
          </div>
          {errors.consent && <p className="text-xs text-hpp-red">{(errors.consent as any).message}</p>}
          {status === "error" && serverError && (
            <div className="flex items-start gap-2 rounded-lg border border-hpp-red/30 bg-hpp-red/5 p-3 text-sm text-hpp-red">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /> <span>{serverError}</span>
            </div>
          )}
          <Button type="submit" size="lg" disabled={status === "submitting"} className="w-full bg-hpp-red text-white hover:bg-hpp-red-dark hpp-shadow-glow">
            {status === "submitting" ? <><Loader2 className="size-4 animate-spin" /> Envoi en cours…</> : <>Envoyer ma demande <ArrowRight className="size-4" /></>}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Préférez le contact direct ? <a href={hppConfig.whatsapp.waMe} target="_blank" rel="noopener noreferrer" className="font-medium text-hpp-navy underline">Écrivez-nous sur WhatsApp</a>.
          </p>
        </form>
      )}
    </section>
  );
}

/* ----------------------------- Footer ----------------------------- */

function Footer() {
  const c = hppConfig;
  const year = new Date().getFullYear();
  return (
    <footer className="mt-auto bg-hpp-navy-dark text-white/80">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-3">
              <Image src="/hpp-logo.jpg" alt="Logo HPP" width={80} height={52} className="h-8 w-auto object-contain" />
              <div>
                <p className="text-sm font-bold text-white">{c.company.name}</p>
                <p className="text-xs text-white/60">{c.company.acronymMeaning}</p>
              </div>
            </div>
            <p className="mt-3 max-w-xs text-xs text-white/60">{c.company.tagline} — {c.company.sloganFr}.</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-white/50">Contact direct</p>
            <ul className="mt-3 space-y-1.5 text-xs">
              {c.phones.map((p) => <li key={p.id}><a href={`tel:${p.tel}`} className="hover:text-white" onClick={() => trackClick("phone_click", p.id)}>{p.display}</a></li>)}
              <li><a href={c.whatsapp.waMe} target="_blank" rel="noopener noreferrer" className="hover:text-white" onClick={() => trackClick("whatsapp_click")}>WhatsApp : {c.whatsapp.display}</a></li>
              <li className="text-white/50">Adresse : {c.address.commune}</li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-white/50">Informations</p>
            <ul className="mt-3 space-y-1.5 text-xs">
              <li>Statut juridique : à confirmer</li>
              <li>Politique de confidentialité : en cours de validation</li>
              <li>Conditions générales : à formaliser</li>
              <li>Domaine officiel : qr.hpph.net (en cours de déploiement)</li>
            </ul>
          </div>
        </div>
        <div className="mt-8 border-t border-white/10 pt-4 text-center text-xs text-white/50">
          © {year} {c.company.name}. Tous droits réservés. — HPP QR Experience, version 2.0 premium.
        </div>
      </div>
    </footer>
  );
}

/* ----------------------------- Barre de contact collante (mobile) ----------------------------- */

function StickyContactBar() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white/95 backdrop-blur-md hpp-shadow-lift md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="grid grid-cols-3 gap-2 p-2">
        <Button asChild variant="outline" size="sm" className="border-hpp-navy/30 text-hpp-navy">
          <a href={`tel:${hppConfig.phones[0].tel}`} onClick={() => trackClick("phone_click", hppConfig.phones[0].id)}><Phone className="size-4" /> Appeler</a>
        </Button>
        <Button asChild size="sm" className="bg-[#25D366] text-white hover:bg-[#1da851]">
          <a href={hppConfig.whatsapp.waMe} target="_blank" rel="noopener noreferrer" onClick={() => trackClick("whatsapp_click")}><MessageCircle className="size-4" /> WhatsApp</a>
        </Button>
        <Button asChild size="sm" className="bg-hpp-red text-white hover:bg-hpp-red-dark">
          <a href="#devis" onClick={(e) => { e.preventDefault(); scrollToId("devis"); trackClick("cta_devis"); }}><Sparkles className="size-4" /> Devis</a>
        </Button>
      </div>
    </div>
  );
}

/* ----------------------------- Racine ----------------------------- */

export default function HppQrExperience() {
  const [selectedService, setSelectedService] = useState<string | null>(null);
  useEffect(() => { track({ event: "qr_page_view", source: detectQrSource() ?? undefined }); }, []);
  const requestService = (id: string) => {
    setSelectedService(id);
    document.getElementById("devis")?.scrollIntoView({ behavior: "smooth", block: "start" });
    trackClick("service_view", id);
  };
  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-white pb-14 md:pb-0">
      <Header />
      <main className="flex-1">
        <Hero />
        <About />
        <Services onRequestService={requestService} />
        <Destinations />
        <Process />
        <ContactSection />
        <Resources />
        <QuoteForm selectedService={selectedService} />
      </main>
      <Footer />
      <StickyContactBar />
    </div>
  );
}
