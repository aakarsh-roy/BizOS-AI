"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/api";
import { useToast } from "@/components/ui/toast";

/**
 * Runs a change with a pending state. Failures show a toast; success can too.
 *
 *   const remove = useAction((id: string) => api.delete(`/leads/${id}`), { success: "Lead deleted" });
 *   <Button loading={remove.pending} onClick={() => remove.run(lead.id)}>Delete</Button>
 */
export function useAction<A extends unknown[], R>(
  action: (...args: A) => Promise<R>,
  options: { success?: string; onSuccess?: (result: R) => void } = {},
) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const latest = useRef({ action, options });
  useEffect(() => {
    latest.current = { action, options };
  });

  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      setPending(true);
      try {
        const result = await latest.current.action(...args);
        if (latest.current.options.success) toast.success(latest.current.options.success);
        latest.current.options.onSuccess?.(result);
        return result;
      } catch (error) {
        toast.error(errorMessage(error));
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [toast],
  );

  return { run, pending };
}
