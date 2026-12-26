"use client";

import { useCallback } from "react";
import useSWR, { type SWRConfiguration } from "swr";
import { api, ApiError, type Params, type RequestOptions } from "@/lib/api";

/** A view that refreshes itself must recover by itself, so it keeps trying: after 2, 4, 8, then every 15 seconds. */
const KEEP_TRYING: SWRConfiguration["onErrorRetry"] = (_error, _key, _config, revalidate, { retryCount }) => {
  setTimeout(() => void revalidate({ retryCount }), Math.min(15_000, 1000 * 2 ** retryCount));
};

type Options<T> = SWRConfiguration<T, ApiError> & {
  params?: Params;
  redirectToLogin?: RequestOptions["redirectToLogin"];
};

/**
 * Loads data and keeps it fresh. Pass `null` as the path to wait.
 *
 *   const { data, error, isLoading, reload } = useApi<Paginated<Lead>>("/leads", { params: { page } });
 */
export function useApi<T>(path: string | null, { params, redirectToLogin, ...config }: Options<T> = {}) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<T, ApiError>(
    path === null ? null : [path, params ?? {}],
    () => api.get<T>(path as string, { params, redirectToLogin }),
    {
      keepPreviousData: true,
      // Retrying cannot fix a refused or missing record, only a flaky connection.
      // "Too many requests" passes too, and without a retry a view that refreshes itself would stop for good.
      shouldRetryOnError: (failure: ApiError) => failure.status === 0 || failure.status === 429 || failure.status >= 500,
      errorRetryCount: 2,
      ...(config.refreshInterval ? { onErrorRetry: KEEP_TRYING } : {}),
      ...config,
    },
  );
  const reload = useCallback(() => void mutate(), [mutate]);
  return { data, error, isLoading, isValidating, mutate, reload };
}
