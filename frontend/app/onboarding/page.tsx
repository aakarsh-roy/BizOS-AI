import type { Metadata } from "next";
import { Suspense } from "react";
import { OnboardingFlow } from "@/components/onboarding/flow";
import { ToastProvider } from "@/components/ui/toast";

export const metadata: Metadata = { title: "Set up your chatbot", robots: { index: false } };

export default function OnboardingPage() {
  return (
    <ToastProvider>
      <Suspense>
        <OnboardingFlow />
      </Suspense>
    </ToastProvider>
  );
}
