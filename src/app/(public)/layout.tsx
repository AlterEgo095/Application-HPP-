import Link from "next/link";
import { MapPin, MessageCircle, Phone } from "lucide-react";
import { PublicHeader } from "@/components/hpp/landing/public-header";
import { hppConfig } from "@/lib/hpp-config";
import { HPPLogo } from "@/components/hpp/logo";

const FOOTER_LINKS = [
  { href: "/services", label: "Services" },
  { href: "/contact", label: "Contact" },
  { href: "/login", label: "Connexion" },
  { href: "/app", label: "Installer l'application" },
  { href: "/legal", label: "Mentions légales" },
];

/**
 * Layout du groupe public : header sticky flouté, contenu, footer sombre
 * toujours en bas de page (flex min-h-screen + mt-auto) avec safe-area.
 */
export default function PublicLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const year = new Date().getFullYear();

  return (
    <div className="flex min-h-screen flex-col bg-white text-gray-900">
      <PublicHeader />
      <main className="flex-1">{children}</main>

      <footer
        className="mt-auto bg-[#0A1224] text-white"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-3">
            {/* Identité */}
            <div>
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-white p-1">
                  <HPPLogo variant="mark" size={34} />
                </div>
                <span className="font-semibold">HPP Import-Export</span>
              </div>
              <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/60">
                {hppConfig.company.sloganFr}
              </p>
            </div>

            {/* Coordonnées */}
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-white/80">
                Coordonnées
              </h2>
              <ul className="mt-4 space-y-1 text-sm">
                {hppConfig.phones.map((phone) => (
                  <li key={phone.id}>
                    <a
                      href={`tel:${phone.tel}`}
                      className="inline-flex items-center gap-2 text-white/70 transition-colors duration-200 hover:text-white"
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
                    className="inline-flex items-center gap-2 text-white/70 transition-colors duration-200 hover:text-white"
                  >
                    <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
                    WhatsApp Business — {hppConfig.whatsapp.display}
                  </a>
                </li>
                <li className="inline-flex items-start gap-2 text-white/70">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>
                    {hppConfig.address.commune},{" "}
                    {hppConfig.address.country}
                  </span>
                </li>
              </ul>
            </div>

            {/* Liens */}
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-white/80">
                Liens
              </h2>
              <ul className="mt-4 space-y-2 text-sm">
                {FOOTER_LINKS.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="inline-flex min-h-11 items-center text-white/70 transition-colors duration-200 hover:text-white"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-10 border-t border-white/10 pt-6 text-sm text-white/60">
            © {year} HPP Import-Export — Kinshasa, RDC
          </div>
        </div>
      </footer>
    </div>
  );
}
