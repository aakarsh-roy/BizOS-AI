"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { patchQuery, readUrl, type UrlSpec, type UrlState } from "@/lib/url-state";

/**
 * State kept in the address. Define `spec` outside the component.
 *
 *   const [filters, setFilters] = useUrlState(SPEC);
 *   setFilters({ status: "open", page: "" });
 *   setFilters({ id }, { push: true });   // Back closes it again
 */
export function useUrlState<S extends UrlSpec>(spec: S) {
  const params = useSearchParams();
  const state = useMemo(() => readUrl(params, spec), [params, spec]);
  const setState = useCallback((patch: Partial<UrlState<S>>, { push = false } = {}) => {
    const url = window.location.pathname + patchQuery(window.location.search, patch as Record<string, string>);
    // The router follows these calls without asking the server for the page again.
    if (push) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, []);
  return [state, setState] as const;
}
