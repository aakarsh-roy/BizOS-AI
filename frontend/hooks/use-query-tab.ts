"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** The open tab, kept in the address as `?tab=` so it survives a reload and can be linked. */
export function useQueryTab<T extends string>(tabs: readonly T[]): [T, (tab: string) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const asked = useSearchParams().get("tab");
  const tab = tabs.find((name) => name === asked) ?? tabs[0];
  const setTab = useCallback(
    (next: string) => router.replace(next === tabs[0] ? pathname : `${pathname}?tab=${next}`, { scroll: false }),
    [pathname, router, tabs],
  );
  return [tab, setTab];
}
