import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SessionProvider } from "@/components/app/session";
import { AppShell, ShellSkeleton } from "@/components/app/shell";
import { ToastProvider } from "@/components/ui/toast";

export const metadata: Metadata = { robots: { index: false } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <SessionProvider fallback={<ShellSkeleton />}>
        <AppShell>{children}</AppShell>
      </SessionProvider>
    </ToastProvider>
  );
}
