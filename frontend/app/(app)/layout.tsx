import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SessionProvider } from "@/components/app/session";
import { AppShell, ShellSkeleton } from "@/components/app/shell";

export const metadata: Metadata = { robots: { index: false } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider fallback={<ShellSkeleton />}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
