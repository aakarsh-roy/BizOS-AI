import type { Metadata } from "next";
import { Suspense } from "react";
import { ConnectionSettings } from "@/components/settings/connections";

export const metadata: Metadata = { title: "Connections" };

export default function Page() {
  return (
    <Suspense>
      <ConnectionSettings />
    </Suspense>
  );
}
