"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { isActive } from "@/components/app/nav";
import { NoAccess } from "@/components/app/no-access";
import { useSession } from "@/components/app/session";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { SETTINGS } from "./nav";

function useSettingsItems() {
  const { can } = useSession();
  return SETTINGS.filter((item) => !item.permission || can(item.permission));
}

/** Wide screens: a list beside the page. Narrow ones: the list is its own page with a way back. */
export function SettingsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { can } = useSession();
  const items = useSettingsItems();
  if (pathname === "/settings") return children;
  const permission = SETTINGS.find((item) => isActive(pathname, item.href))?.permission;

  return (
    <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10">
      <Link
        href="/settings"
        className="-ml-1.5 mb-3 inline-flex h-8 items-center gap-1 rounded-sm pr-2 text-sm font-medium text-muted hover:text-ink lg:hidden"
      >
        <ChevronLeft aria-hidden="true" className="size-4" /> Settings
      </Link>
      <nav aria-label="Settings" className="self-start max-lg:hidden lg:sticky lg:top-20">
        <p className="px-2.5 pb-2 font-display text-base font-semibold">Settings</p>
        <ul className="grid gap-0.5">
          {items.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium",
                    active ? "bg-primary-soft font-semibold text-primary-text" : "text-muted hover:bg-hover hover:text-ink",
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="min-w-0 max-w-3xl">
        {permission && !can(permission) ? (
          <>
            <PageHeader title="Settings" />
            <NoAccess />
          </>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

export function SettingsIndex() {
  const router = useRouter();
  const items = useSettingsItems();
  const wide = useMediaQuery("(min-width: 1024px)");
  useEffect(() => {
    if (wide) router.replace("/settings/profile");
  }, [router, wide]);

  return (
    <div className="lg:hidden">
      <PageHeader title="Settings" />
      <Card>
        <ul>
          {items.map(({ href, label, hint, icon: Icon }) => (
            <li key={href} className="border-b border-line last:border-0">
              <Link href={href} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-hover focus-visible:-outline-offset-2">
                <Icon aria-hidden="true" className="size-5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-muted">{hint}</span>
                </span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-subtle" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
