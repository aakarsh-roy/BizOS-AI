import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SkeletonRows } from "@/components/ui/states";

export const metadata: Metadata = { title: "Chatbot" };

export default function ChatbotPage() {
  return (
    <>
      <PageHeader title="Chatbot" description="How your chatbot looks, talks and helps." />
      <Card>
        <SkeletonRows />
      </Card>
    </>
  );
}
