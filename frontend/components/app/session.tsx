"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, type ReactNode } from "react";
import { useSWRConfig } from "swr";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { forgetReplies } from "@/lib/replies";
import { signedIn } from "@/lib/signed-in";
import { can, type Permission } from "@/lib/permissions";
import type { Session, User, Workspace } from "@/types";
import { ErrorState } from "@/components/ui/states";

interface SessionContextValue {
  user: User;
  workspace: Workspace;
  can: (permission: Permission) => boolean;
  /** Loads the user and workspace again, for example after saving settings. */
  reload: () => void;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** The logged-in user and workspace. Always present on dashboard pages. */
export function useSession(): SessionContextValue {
  const context = use(SessionContext);
  if (!context) throw new Error("useSession needs SessionProvider above it");
  return context;
}

export function useLogout() {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  return useCallback(async () => {
    await api.post("/auth/logout").catch(() => undefined);
    signedIn.set(false);
    // The next person on this computer must not see cached data.
    forgetReplies();
    await mutate(() => true, undefined, { revalidate: false });
    router.replace("/login");
  }, [mutate, router]);
}

export function SessionProvider({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const router = useRouter();
  const logout = useLogout();
  const { data, error, reload } = useApi<Session>("/auth/me");
  const needsWorkspace = data !== undefined && data.workspace === null;

  useEffect(() => {
    if (data) signedIn.set(true);
    if (needsWorkspace) router.replace("/onboarding");
  }, [data, needsWorkspace, router]);

  const value = useMemo<SessionContextValue | null>(() => {
    if (!data?.workspace) return null;
    const { user, workspace } = data;
    return { user, workspace, can: (permission) => can(user.role, permission), reload, logout };
  }, [data, logout, reload]);

  if (value) return <SessionContext value={value}>{children}</SessionContext>;
  if (error && error.code !== "session_expired") {
    return (
      <main className="grid min-h-dvh place-items-center">
        <ErrorState error={error} onRetry={reload} title="We couldn't open your workspace" />
      </main>
    );
  }
  return fallback;
}
