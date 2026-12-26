"use client";

import { useCallback } from "react";
import useSWR, { type SWRConfiguration } from "swr";
import { api, ApiError, type Params, type RequestOptions } from "@/lib/api";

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
      shouldRetryOnError: (failure: ApiError) => failure.status === 0 || failure.status >= 500,
      errorRetryCount: 2,
      ...config,
    },
  );
  const reload = useCallback(() => void mutate(), [mutate]);
  return { data, error, isLoading, isValidating, mutate, reload };
}
