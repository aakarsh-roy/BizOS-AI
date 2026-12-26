import {
  BarChart3,
  BookOpen,
  Code2,
  Inbox,
  LayoutDashboard,
  MessageCircle,
  Settings,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
}

/** First group: daily work. Second group: the chatbot itself and the workspace. */
export const NAV: NavItem[][] = [
  [
    { href: "/overview", label: "Overview", icon: LayoutDashboard },
    { href: "/inbox", label: "Inbox", icon: Inbox },
    { href: "/leads", label: "Leads", icon: Users },
    { href: "/tickets", label: "Tickets", icon: Ticket },
  ],
  [
    { href: "/knowledge", label: "Knowledge", icon: BookOpen },
    { href: "/chatbot", label: "Chatbot", icon: MessageCircle },
    { href: "/analytics", label: "Analytics", icon: BarChart3 },
    { href: "/install", label: "Install", icon: Code2, permission: "install" },
    { href: "/settings", label: "Settings", icon: Settings },
  ],
];

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
