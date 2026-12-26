import type { Metadata } from "next";
import { SettingsIndex } from "@/components/settings/settings-shell";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <SettingsIndex />;
}
