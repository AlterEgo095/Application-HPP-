import type { Metadata } from "next";
import { LandingView } from "@/components/hpp/landing/landing-view";

// Page d'accueil du domaine hpph.net — titre absolu (bypass le template du layout racine)
export const metadata: Metadata = {
  title: { absolute: "HPP Import-Export — Votre partenaire, vos opportunités mondiales" },
  description:
    "HPP Import-Export : intégrateur logistique international reliant la RDC à la Chine, Dubaï, Paris et Bruxelles. Suivi d'expéditions, devis, documents et gestion — clients et équipe HPP, dans une seule application.",
};

// SEO : Organization JSON-LD (coordonnées déclarées dans hpp-config)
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
  areaServed: ["CD", "AE", "CN", "FR", "BE"],
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />
      <LandingView />
    </>
  );
}
