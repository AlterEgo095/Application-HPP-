"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, Menu, X } from "lucide-react";
import { HPPLogo } from "@/components/hpp/logo";
import { ThemeToggle } from "@/components/hpp/theme-toggle";

const NAV_LINKS = [
  { href: "/", label: "Accueil" },
  { href: "/services", label: "Services" },
  { href: "/contact", label: "Contact" },
  { href: "/app", label: "Application" },
];

/**
 * En-tête public HPP : sticky, flouté, avec panneau mobile simple (useState).
 */
export function PublicHeader() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <header className="sticky top-0 z-50 border-b border-gray-200 bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setOpen(false)}>
          <HPPLogo variant="mark" size={36} />
          <span className="hidden flex-col leading-none sm:flex">
            <span className="text-[15px] font-bold tracking-tight text-gray-900 dark:text-gray-100">HPP Import-Export</span>
            <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-gray-500 dark:text-gray-400">
              Global Logistics
            </span>
          </span>
        </Link>

        {/* Navigation desktop */}
        <nav className="hidden items-center gap-2 md:flex" aria-label="Navigation principale">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`rounded-full px-4 py-2.5 text-sm transition-colors duration-200 ${
                isActive(link.href)
                  ? "bg-navy-500/10 font-semibold text-navy-500"
                  : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
              }`}
            >
              {link.label}
            </Link>
          ))}
          <ThemeToggle />
          <Link
            href="/login"
            className="ml-1 inline-flex h-10 items-center gap-2 rounded-full bg-navy-500 px-5 text-sm font-semibold text-white shadow-elevation-1 transition-all duration-200 hover:bg-navy-600 active:scale-[0.98]"
          >
            <LogIn className="size-4" aria-hidden="true" />
            Se connecter
          </Link>
        </nav>

        {/* Bouton menu mobile */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-gray-900 transition-colors duration-200 hover:bg-gray-50 md:hidden"
          aria-expanded={open}
          aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
        >
          {open ? (
            <X className="size-5" aria-hidden="true" />
          ) : (
            <Menu className="size-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Panneau mobile simple */}
      {open && (
        <nav
          className="border-t border-gray-200 bg-white/95 backdrop-blur-md md:hidden"
          aria-label="Navigation mobile"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4 sm:px-6">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className={`flex h-11 items-center rounded-xl px-4 text-sm transition-colors duration-200 ${
                  isActive(link.href)
                    ? "bg-navy-500/10 font-semibold text-navy-500"
                    : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-gray-500">Thème</span>
              <ThemeToggle />
            </div>
            <Link
              href="/login"
              onClick={() => setOpen(false)}
              className="mt-2 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-navy-500 px-5 text-sm font-semibold text-white transition-all duration-200 hover:bg-navy-600 active:scale-[0.98]"
            >
              <LogIn className="size-4" aria-hidden="true" />
              Se connecter
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
