import type { Metadata } from "next";
import { InstallPage } from "@/components/install/install-page";

export const metadata: Metadata = { title: "Install" };

export default function Page() {
  return <InstallPage />;
}
