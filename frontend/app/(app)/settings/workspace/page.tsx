import type { Metadata } from "next";
import { WorkspaceSettings } from "@/components/settings/workspace";

export const metadata: Metadata = { title: "Workspace" };

export default function Page() {
  return <WorkspaceSettings />;
}
