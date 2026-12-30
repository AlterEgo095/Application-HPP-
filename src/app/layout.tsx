import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { Providers } from "@/components/providers";
import { ServiceWorkerRegister } from "@/components/hpp/service-worker-register";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// HPP Platform — hpph.net (domaine racine, D1/D24)
// 8J-fix : hpph.net = APPLICATION. Les mots-clés « destinations/services » appartiennent à la
// vitrine marketing qr.hpph.net (domaine séparé) — aucune duplication SEO entre les deux domaines.
const SITE_NAME = "HPP Import-Export — Plateforme";
const SITE_DESCRIPTION =
  "Plateforme HPP Import & Export : espace client (suivi de colis, devis, factures, documents) et espace équipe (CRM, expéditions, conteneurs, gestion) — une seule application sécurisée.";

export const metadata: Metadata = {
  metadataBase: new URL("https://hpph.net"),
  title: {
    default: SITE_NAME,
    template: "%s · HPP Import-Export",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "HPP Import-Export", "plateforme HPP", "portail client HPP", "espace client logistique",
    "suivi de colis", "devis", "factures", "espace équipe",
  ],
  authors: [{ name: "HPP Import-Export" }],
  applicationName: "HPP",
  manifest: "/manifest.webmanifest",
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
  icons: {
    icon: [
      { url: "/favicon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/hpp-icon-192.png", type: "image/png" },
    ],
    apple: [{ url: "/hpp-icon-192.png" }],
  },
  openGraph: {
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: "/",
    siteName: "HPP Import-Export",
    locale: "fr_FR",
    type: "website",
    images: [{ url: "/hpp-icon-512.png", width: 512, height: 512, alt: "Logo HPP" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#1B3A6B",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <Providers>
          {children}
          <Toaster />
          <ServiceWorkerRegister />
        </Providers>
      </body>
    </html>
  );
}
