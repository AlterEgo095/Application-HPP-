import type { Metadata } from "next";
import { MapPin, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import { hppConfig } from "@/lib/hpp-config";
import { QuoteForm } from "@/components/hpp/landing/quote-form";

export const metadata: Metadata = {
  title: "Contact & demande de devis",
  description:
    "Contactez HPP Import-Export à Kinshasa par téléphone ou WhatsApp, ou envoyez votre demande de devis en ligne.",
};

export default function ContactPage() {
  return (
    <>
      {/* Hero court sur dégradé sombre */}
      <section className="bg-gradient-to-br from-[#06122B] via-[#0A1E4D] to-[#0B5FFF] py-14 text-white md:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-sm font-semibold uppercase tracking-wide text-[#00D4AA]">
            Contact
          </p>
          <h1 className="mt-2 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-5xl">
            Contact & demande de devis
          </h1>
          <p className="mt-4 max-w-2xl leading-relaxed text-white/80">
            Téléphone, WhatsApp ou formulaire : choisissez le canal qui vous convient. HPP étudie
            votre demande puis établit un devis détaillé.
          </p>
        </div>
      </section>

      <section className="bg-[#F8FAFC] py-14 md:py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 sm:px-6 lg:grid-cols-5">
          {/* Canaux directs — uniquement les coordonnées déclarées dans hpp-config */}
          <div className="space-y-4 lg:col-span-2">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-[#0B5FFF]/10 text-[#0B5FFF]">
                  <Phone className="size-5" aria-hidden="true" />
                </span>
                <h2 className="font-semibold text-[#0F172A]">Par téléphone</h2>
              </div>
              <div className="mt-4 space-y-2">
                {hppConfig.phones.map((phone) => (
                  <a
                    key={phone.id}
                    href={`tel:${phone.tel}`}
                    className="flex h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#0B5FFF] transition-colors duration-200 hover:bg-[#0B5FFF]/5"
                  >
                    {phone.display}
                  </a>
                ))}
              </div>
            </div>

            <a
              href={hppConfig.whatsapp.waMe}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm transition-all duration-200 hover:shadow-md"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#30A46C]/10 text-[#30A46C]">
                <MessageCircle className="size-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-semibold text-[#0F172A]">WhatsApp Business</span>
                <span className="mt-1 block text-sm text-[#475569]">
                  {hppConfig.whatsapp.display} — prise de contact directe avec l'équipe
                </span>
              </span>
            </a>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-[#0B5FFF]/10 text-[#0B5FFF]">
                  <MapPin className="size-5" aria-hidden="true" />
                </span>
                <h2 className="font-semibold text-[#0F172A]">Adresse</h2>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-[#475569]">
                {hppConfig.address.commune}
                <br />
                {hppConfig.address.country}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-[#00D4AA]/10 text-[#0B5FFF]">
                  <ShieldCheck className="size-5" aria-hidden="true" />
                </span>
                <h2 className="font-semibold text-[#0F172A]">Vos informations</h2>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-[#475569]">
                Les données transmises via ce formulaire sont utilisées uniquement pour étudier
                votre demande.
              </p>
            </div>
          </div>

          {/* Formulaire de devis (contrat API strict) */}
          <div className="lg:col-span-3">
            <QuoteForm />
          </div>
        </div>
      </section>
    </>
  );
}
