"use client";

import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";

/** One lead or ticket: loads it, saves changes and adds notes. `kind` is also the name in the response. */
export function useRecord<T>(kind: "lead" | "ticket", id: string, onChanged: () => void) {
  const path = `/${kind}s/${id}`;
  const { data, error, reload, mutate } = useApi<Record<string, T>>(path, { keepPreviousData: false });
  const apply = (result: Record<string, T>) => {
    void mutate(result, { revalidate: false });
    onChanged();
  };
  const patch = async (changes: Record<string, unknown>) => apply(await api.patch<Record<string, T>>(path, changes));
  const save = useAction(patch, { success: "Saved" });
  const addNote = async (text: string) => apply(await api.post<Record<string, T>>(`${path}/notes`, { text }));
  return { record: data?.[kind], error, reload, patch, save, addNote };
}
