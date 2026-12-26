"use client";

// clsx and not cn(): this file is part of the public page, which stays free of tailwind-merge.
import { clsx } from "clsx";
import { createContext, use, type ReactNode } from "react";
import type { Brand } from "@/lib/brand";

const BrandContext = createContext<Brand | null>(null);

export function BrandProvider({ brand, children }: { brand: Brand; children: ReactNode }) {
  return <BrandContext value={brand}>{children}</BrandContext>;
}

export function useBrand(): Brand {
  const brand = use(BrandContext);
  if (!brand) throw new Error("useBrand needs BrandProvider above it");
  return brand;
}

/** Desk bell: the default mark until a deployment sets its own logo. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={clsx("size-7", className)}>
      <rect width="32" height="32" rx="7" fill="var(--brand)" />
      <path
        fill="var(--brand-ink)"
        d="M14.5 7.5h3a.9.9 0 0 1 0 1.8h-.6v1.6A8.6 8.6 0 0 1 24.6 19H7.4a8.6 8.6 0 0 1 7.7-8.1V9.3h-.6a.9.9 0 0 1 0-1.8ZM7 21h18a1.5 1.5 0 0 1 0 3H7a1.5 1.5 0 0 1 0-3Z"
      />
    </svg>
  );
}

export function BrandLogo({ className }: { className?: string }) {
  const { name, logoUrl } = useBrand();
  return (
    <span className={clsx("inline-flex min-w-0 items-center gap-2.5", className)}>
      {logoUrl ? (
        // Plain img: the address is set at runtime, so its host cannot be listed in the build.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="size-7 rounded-md object-contain" />
      ) : (
        <BrandMark className="shrink-0" />
      )}
      <span className="truncate font-display text-base font-semibold tracking-tight">{name}</span>
    </span>
  );
}
