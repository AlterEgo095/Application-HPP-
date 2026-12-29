import Image from "next/image";
import { cn } from "@/lib/utils";

type LogoVariant = "full" | "mark" | "monogram";

/**
 * HPPLogo — intégration du logo officiel (Phase 8J §3.1).
 * `full` : logo complet · `mark` : marque carrée · `monogram` : monogramme vectoriel.
 */
export function HPPLogo({
  variant = "mark",
  className,
  priority = false,
  sizes,
  size,
}: {
  variant?: LogoVariant;
  className?: string;
  priority?: boolean;
  sizes?: string;
  size?: number;
}) {
  if (variant === "monogram") {
    return (
      <span
        role="img"
        aria-label="HPP Import-Export"
        style={{ width: size, height: size }}
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center rounded-[22%] bg-navy-500 font-bold tracking-tight text-white shadow-elevation-1",
          className
        )}
      >
        HPP
        <span
          aria-hidden="true"
          className="absolute bottom-[12%] left-1/2 h-[3%] w-[42%] -translate-x-1/2 rounded-full bg-red-500"
        />
      </span>
    );
  }

  if (variant === "full") {
    return (
      <Image
        src="/hpp-logo.jpg"
        alt="HPP Import & Export — Global Logistics, Trusted Partners"
        width={1170}
        height={758}
        priority={priority}
        sizes={sizes ?? "(max-width: 768px) 260px, 360px"}
        style={size ? { width: size, height: "auto" } : undefined}
        className={cn("object-contain", className)}
      />
    );
  }

  return (
    <Image
      src="/hpp-mark.png"
      alt="HPP Import-Export"
      width={420}
      height={420}
      priority={priority}
      sizes={sizes ?? `${size ?? 32}px`}
      style={size ? { width: size, height: size } : undefined}
      className={cn("shrink-0 rounded-lg object-contain", className)}
    />
  );
}

/** Logo + wordmark pour les en-têtes compacts. */
export function HPPLogoLockup({
  className,
  size = 32,
  showName = true,
}: {
  className?: string;
  size?: number;
  showName?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <HPPLogo variant="mark" size={size} />
      {showName && (
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-bold tracking-tight text-gray-900 dark:text-gray-100">
            HPP Import-Export
          </span>
          <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-gray-500 dark:text-gray-400">
            Global Logistics
          </span>
        </span>
      )}
    </span>
  );
}
