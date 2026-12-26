import type { Metadata } from "next";
import { Suspense } from "react";
import { Leads } from "@/components/records/leads";

export const metadata: Metadata = { title: "Leads" };

export default function LeadsPage() {
  return (
    <Suspense>
      <Leads />
    </Suspense>
  );
}
