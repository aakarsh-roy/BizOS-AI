import type { Metadata } from "next";
import { Suspense } from "react";
import { TestCheckout } from "@/components/settings/test-checkout";

export const metadata: Metadata = { title: "Test checkout" };

export default function Page() {
  return (
    <Suspense>
      <TestCheckout />
    </Suspense>
  );
}
