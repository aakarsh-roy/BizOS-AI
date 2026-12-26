import { Bell, Building2, CreditCard, History, Plug, ShieldCheck, UserRound, Users, type LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface SettingsItem {
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Without it, everyone may open the page. */
  permission?: Permission;
}

export const SETTINGS: SettingsItem[] = [
  { href: "/settings/profile", label: "Profile", hint: "Your name and password", icon: UserRound },
  { href: "/settings/workspace", label: "Workspace", hint: "Business name, website, time zone", icon: Building2, permission: "edit_workspace" },
  { href: "/settings/team", label: "Team", hint: "Who can log in and what they may do", icon: Users, permission: "manage_team" },
  { href: "/settings/notifications", label: "Notifications", hint: "Which emails you get", icon: Bell, permission: "edit_workspace" },
  { href: "/settings/privacy", label: "Privacy", hint: "How long chats are kept, visitor data", icon: ShieldCheck, permission: "delete_records" },
  { href: "/settings/connections", label: "Connections", hint: "Send events to other tools, API keys", icon: Plug, permission: "edit_workspace" },
  { href: "/settings/billing", label: "Billing", hint: "Your plan and usage", icon: CreditCard, permission: "edit_workspace" },
  { href: "/settings/activity", label: "Activity", hint: "Who changed what", icon: History, permission: "edit_workspace" },
];
