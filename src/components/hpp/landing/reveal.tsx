"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Animation d'entrée HPP (fade + y:16), déclenchée à l'apparition dans le viewport.
 * Version CSS + IntersectionObserver (zéro dépendance JS — audit AUDIT-6 bundle).
 * Utilisée par toutes les sections publiques — subtile et non envahissante.
 */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      el.classList.add("hpp-reveal-in");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            el.classList.add("hpp-reveal-in");
            io.disconnect();
          }
        }
      },
      { rootMargin: "-64px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`hpp-reveal ${className ?? ""}`}
      style={delay ? { transitionDelay: `${delay}s` } : undefined}
    >
      {children}
    </div>
  );
}
