import type { Metadata } from "next";
import { ActivitySettings } from "@/components/settings/activity";

export const metadata: Metadata = { title: "Activity" };

export default function Page() {
  return <ActivitySettings />;
}
