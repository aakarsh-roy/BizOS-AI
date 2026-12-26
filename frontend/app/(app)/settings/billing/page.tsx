import type { Metadata } from "next";
import { Suspense } from "react";
import { BillingSettings } from "@/components/settings/billing";

export const metadata: Metadata = { title: "Billing" };

export default function Page() {
  return (
    <Suspense>
      <BillingSettings />
    </Suspense>
  );
}
