import type { Metadata } from "next";
import { NotificationSettings } from "@/components/settings/notifications";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return <NotificationSettings />;
}
