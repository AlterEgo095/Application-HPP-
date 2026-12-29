import type { Metadata } from "next";
import { MessageCircle, Phone } from "lucide-react";
import { hppConfig } from "@/lib/hpp-config";

export const metadata: Metadata = {
  title: "Mentions légales",
  description:
    "Mentions légales de la plateforme HPP Import-Export (hpph.net) : éditeur, coordonnées, propriété intellectuelle, données personnelles et hébergement.",
};

/**
 * Mentions légales sobres — uniquement les données établies dans hpp-config.
 * Les éléments non confirmés sont présentés comme tels (statut D7).
 */
export default function LegalPage() {
  return (
    <>
      <section className="border-b border-[#E2E8F0] bg-[#F8FAFC] py-12">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <h1 className="text-3xl font-bold tracking-tight text-[#0F172A] md:text-4xl">
            Mentions légales
          </h1>
          <p className="mt-3 text-[#475569]">
            Informations légales relatives au site hpph.net et à la plateforme HPP.
          </p>
        </div>
      </section>

      <section className="py-12 md:py-16">
        <div className="mx-auto max-w-3xl space-y-10 px-4 text-[#475569] sm:px-6">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Éditeur du site</h2>
            <p className="mt-3 leading-relaxed">
              Le site hpph.net est édité par{" "}
              <strong className="font-semibold text-[#0F172A]">HPP Import-Export</strong> (HPP),
              intégrateur logistique international basé à {hppConfig.address.commune},{" "}
              {hppConfig.address.country}.
            </p>
            <p className="mt-3 leading-relaxed">
              Statut juridique : en cours de confirmation (D7). Les identifiants d'enregistrement
              (raison sociale complète, RCCM, NIF) ne sont pas publiés à ce jour.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Coordonnées publiées</h2>
            <ul className="mt-3 space-y-3">
              {hppConfig.phones.map((phone) => (
                <li key={phone.id}>
                  <a
                    href={`tel:${phone.tel}`}
                    className="inline-flex h-11 items-center gap-2 rounded-xl px-3 font-medium text-[#0B5FFF] transition-colors duration-200 hover:bg-[#0B5FFF]/5"
                  >
                    <Phone className="size-4 shrink-0" aria-hidden="true" />
                    {phone.display}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href={hppConfig.whatsapp.waMe}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center gap-2 rounded-xl px-3 font-medium text-[#0B5FFF] transition-colors duration-200 hover:bg-[#0B5FFF]/5"
                >
                  <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
                  WhatsApp Business — {hppConfig.whatsapp.display}
                </a>
              </li>
            </ul>
            <p className="mt-3 leading-relaxed">
              Adresse e-mail officielle : en cours de validation — aucune adresse n'est publiée à
              ce jour.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Propriété intellectuelle</h2>
            <p className="mt-3 leading-relaxed">
              L'ensemble des contenus du site (textes, structure, éléments visuels) est protégé.
              Toute reproduction, totale ou partielle, sans autorisation écrite préalable de HPP
              Import-Export est interdite. Les marques et logos cités sur ce site appartiennent à
              leurs propriétaires respectifs.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Données personnelles</h2>
            <p className="mt-3 leading-relaxed">
              Les demandes de devis transmises via le formulaire (nom, contact, e-mail, détails de
              la demande) sont utilisées uniquement pour étudier et répondre à votre demande. Le
              consentement est recueilli avant chaque envoi. Aucune donnée n'est cédée à des tiers.
            </p>
            <p className="mt-3 leading-relaxed">
              Pour exercer vos droits (accès, rectification, suppression), contactez HPP via les
              coordonnées publiées ci-dessus.
            </p>
          </div>

          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Hébergement et sécurité</h2>
            <p className="mt-3 leading-relaxed">
              La plateforme est hébergée sur un VPS dédié ; les échanges sont chiffrés via TLS
              (HTTPS).
            </p>
          </div>

          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Évolution des mentions</h2>
            <p className="mt-3 leading-relaxed">
              Ces mentions seront complétées à mesure de la finalisation du cadre juridique de la
              plateforme (politique de confidentialité, conditions générales).
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
