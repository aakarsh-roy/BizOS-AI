import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatbotPage } from "@/components/chatbot/chatbot-page";

export const metadata: Metadata = { title: "Chatbot" };

export default function Page() {
  return (
    <Suspense>
      <ChatbotPage />
    </Suspense>
  );
}
