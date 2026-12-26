import type { Metadata } from "next";
import { Suspense } from "react";
import { Tickets } from "@/components/records/tickets";

export const metadata: Metadata = { title: "Tickets" };

export default function TicketsPage() {
  return (
    <Suspense>
      <Tickets />
    </Suspense>
  );
}
