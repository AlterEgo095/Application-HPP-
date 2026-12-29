"use client";

import Image from "next/image";
import { CheckCircle2 } from "lucide-react";
import { hppConfig } from "@/lib/hpp-config";
import { Reveal } from "./reveal";

/**
 * Grille animée des 10 services HPP — image, résumé, détail,
 * prestations incluses (CheckCircle2) et profil client en pilule.
 */
export function ServicesGrid() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {hppConfig.services.map((service, index) => (
        <Reveal key={service.id} delay={(index % 2) * 0.08} className="h-full">
          <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm transition-shadow duration-200 hover:shadow-md">
            <div className="relative h-52 overflow-hidden">
              <Image
                src={service.image}
                alt={service.name}
                width={800}
                height={600}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex flex-1 flex-col gap-4 p-6">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">{service.name}</h2>
                <p className="mt-1 text-sm font-medium text-[#0B5FFF]">{service.short}</p>
                <p className="mt-3 text-sm leading-relaxed text-[#475569]">{service.long}</p>
              </div>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {service.included.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-sm text-[#475569]">
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-[#30A46C]"
                      aria-hidden="true"
                    />
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-1">
                <span className="inline-flex max-w-full rounded-full bg-[#0B5FFF]/10 px-3 py-1.5 text-xs font-semibold text-[#0B5FFF]">
                  Pour qui : {service.profile}
                </span>
              </div>
            </div>
          </article>
        </Reveal>
      ))}
    </div>
  );
}
