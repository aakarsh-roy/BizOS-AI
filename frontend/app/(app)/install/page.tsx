import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SkeletonRows } from "@/components/ui/states";

export const metadata: Metadata = { title: "Install" };

export default function InstallPage() {
  return (
    <>
      <PageHeader title="Install" description="Put the chatbot on your website." />
      <Card>
        <SkeletonRows />
      </Card>
    </>
  );
}
