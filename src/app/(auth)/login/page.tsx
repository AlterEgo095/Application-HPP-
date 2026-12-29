import type { Metadata } from "next";
import { LoginForm } from "./login-client";

/**
 * /login — conteneur Server Component.
 * 8J-fix : lit `?tab=client|staff` (point d'entrée hpph.net/ → « Espace Client » / « Espace Équipe HPP »)
 * et présélectionne l'onglet correspondant. Sans paramètre : comportement historique (Client).
 * Le rendu reste dynamique (searchParams) → aucun Suspense/flash, SEO et a11y inchangés.
 */

export const metadata: Metadata = {
  title: "Connexion",
  description:
    "Connectez-vous à votre espace HPP : espace client (suivi de colis, devis, factures) ou espace équipe (CRM, expéditions, gestion).",
};

type LoginSearchParams = Promise<{ tab?: string | string[] }>;

export default async function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const initialMode = raw === "staff" ? "staff" : "client";
  return <LoginForm initialMode={initialMode} />;
}
