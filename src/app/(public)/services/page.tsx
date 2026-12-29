import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { hppConfig } from "@/lib/hpp-config";
import { ServicesGrid } from "@/components/hpp/landing/services-view";

export const metadata: Metadata = {
  title: "Nos services",
  description:
    "Import-export, achat et approvisionnement, sourcing, fret aérien et maritime, groupage LCL/FCL, colis, dédouanement, véhicules et voyages d'affaires : les services HPP Import-Export entre la RDC et le monde.",
};

export default function ServicesPage() {
  return (
    <>
      {/* Hero court sur dégradé sombre */}
      <section className="bg-gradient-to-br from-[#06122B] via-[#0A1E4D] to-[#0B5FFF] py-14 text-white md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-sm font-semibold uppercase tracking-wide text-[#00D4AA]">
            Nos services
          </p>
          <h1 className="mt-2 max-w-3xl text-3xl font-bold leading-tight tracking-tight md:text-5xl">
            Dix prestations intégrées, du sourcing à la livraison
          </h1>
          <p className="mt-4 max-w-2xl leading-relaxed text-white/80">
            {hppConfig.company.valueProp}
          </p>
          <Link
            href="/contact"
            className="mt-7 inline-flex h-11 items-center gap-2 rounded-full border border-white/60 px-6 text-sm font-semibold text-white transition-all duration-200 hover:bg-white/10 active:scale-[0.97]"
          >
            Demander un devis
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Grille des 10 services */}
      <section className="bg-[#F8FAFC] py-14 md:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <ServicesGrid />
        </div>
      </section>
    </>
  );
}
