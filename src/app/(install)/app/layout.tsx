import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Installer l'application",
  description: "Installez la plateforme HPP sur votre téléphone — iOS et Android, mode application autonome.",
  alternates: { canonical: "/app" },
};

export default function InstallLayout({ children }: { children: React.ReactNode }) {
  return children;
}
