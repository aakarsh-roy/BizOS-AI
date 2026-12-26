import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SkeletonRows } from "@/components/ui/states";

export const metadata: Metadata = { title: "Tickets" };

export default function TicketsPage() {
  return (
    <>
      <PageHeader title="Tickets" description="Requests your team needs to follow up." />
      <Card>
        <SkeletonRows />
      </Card>
    </>
  );
}
