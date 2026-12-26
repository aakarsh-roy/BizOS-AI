"use client";

import { Building2, LogOut, Menu as MenuIcon, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand";
import { ThemeMenu } from "@/components/theme-menu";
import { Avatar } from "@/components/ui/avatar";
import { CountBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/states";
import { useAction } from "@/hooks/use-action";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { isActive, NAV, type NavItem } from "./nav";
import { useSession } from "./session";
import { useWaiting, WaitingAlert } from "./waiting";

const WAITING = "waiting for a person";

function useNav(): NavItem[][] {
  const { can } = useSession();
  return NAV.map((group) => group.filter((item) => !item.permission || can(item.permission)));
}

function NavList({ waiting, onNavigate }: { waiting: number; onNavigate?: () => void }) {
  const pathname = usePathname();
  const groups = useNav();
  return (
    <nav aria-label="Main" className="px-3 py-3">
      {groups.map((group, index) => (
        <ul key={index} className={cn("grid gap-0.5", index > 0 && "mt-3 border-t border-line pt-3")}>
          {group.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium max-lg:h-11",
                    active ? "bg-primary-soft font-semibold text-primary-text" : "text-muted hover:bg-hover hover:text-ink",
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="flex-1">{label}</span>
                  {href === "/inbox" && <CountBadge count={waiting} label={WAITING} />}
                </Link>
              </li>
            );
          })}
        </ul>
      ))}
    </nav>
  );
}

/** Phones: the four daily screens within thumb reach, everything else under Menu. */
function BottomBar({ waiting, onMenu }: { waiting: number; onMenu: () => void }) {
  const pathname = usePathname();
  const [daily, other] = useNav();
  const inOther = other.some((item) => isActive(pathname, item.href));
  const itemClass = (active: boolean) =>
    cn(
      "relative flex h-14 w-full flex-col items-center justify-center gap-1 text-xs focus-visible:-outline-offset-2",
      active ? "font-semibold text-primary-text" : "font-medium text-muted",
    );
  return (
    <nav
      aria-label="Shortcuts"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {daily.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? "page" : undefined} className={itemClass(active)}>
                <span className="relative">
                  <Icon aria-hidden="true" className="size-5" />
                  {href === "/inbox" && (
                    <span className="absolute -top-1.5 left-3">
                      <CountBadge count={waiting} label={WAITING} />
                    </span>
                  )}
                </span>
                {label}
              </Link>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={onMenu} aria-haspopup="dialog" className={itemClass(inOther)}>
            <MenuIcon aria-hidden="true" className="size-5" />
            Menu
          </button>
        </li>
      </ul>
    </nav>
  );
}

function UserMenu() {
  const { user, logout } = useSession();
  return (
    <Menu
      trigger={
        <button
          type="button"
          aria-label={`Account: ${user.name}`}
          className="grid size-10 place-items-center rounded-full hover:bg-hover"
        >
          <Avatar name={user.name} />
        </button>
      }
    >
      <div className="max-w-64 px-2.5 py-2 text-sm">
        <p className="truncate font-semibold">{user.name}</p>
        <p className="truncate text-muted">{user.email}</p>
      </div>
      <MenuSeparator />
      <MenuItem href="/settings" icon={<Settings />}>
        Settings
      </MenuItem>
      {user.is_superadmin && (
        <MenuItem href="/admin" icon={<Building2 />}>
          Clients
        </MenuItem>
      )}
      <MenuItem icon={<LogOut />} onSelect={() => void logout()}>
        Log out
      </MenuItem>
    </Menu>
  );
}

function VerifyEmailNotice({ className }: { className?: string }) {
  const { user } = useSession();
  const resend = useAction(() => api.post("/auth/resend-verification"), { success: `We sent a new link to ${user.email}` });
  if (user.email_verified) return null;
  return (
    <Notice
      className={className}
      title="Confirm your email address"
      actions={
        <Button size="sm" variant="secondary" loading={resend.pending} onClick={() => void resend.run()}>
          Send the link again
        </Button>
      }
    >
      Open the link we sent to {user.email}. Until then we can&apos;t email you about new leads and chats.
    </Notice>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { workspace } = useSession();
  const { count: waiting, arrivals, dismiss } = useWaiting();
  // The inbox fills the window and scrolls inside its own columns.
  const fills = usePathname() === "/inbox";
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="fixed top-2 left-2 z-60 -translate-y-20 rounded-md bg-ink px-4 py-2 text-sm font-semibold text-canvas focus:translate-y-0"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 flex h-dvh flex-col border-r border-line bg-surface max-lg:hidden">
        <Link href="/overview" className="flex h-14 shrink-0 items-center border-b border-line px-5 focus-visible:-outline-offset-4">
          <BrandLogo />
        </Link>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NavList waiting={waiting} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-surface pr-3 pl-4 sm:pl-6 lg:pl-8">
          <p className="truncate text-sm font-semibold">{workspace.name}</p>
          <div className="flex shrink-0 items-center gap-1">
            <ThemeMenu />
            <UserMenu />
          </div>
        </header>
        {fills ? (
          <main
            id="main"
            tabIndex={-1}
            className="flex h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] flex-col outline-none lg:h-[calc(100dvh-3.5rem)]"
          >
            <VerifyEmailNotice className="m-3" />
            <div className="min-h-0 flex-1">{children}</div>
          </main>
        ) : (
          <main id="main" tabIndex={-1} className="flex-1 px-4 pt-6 pb-24 outline-none sm:px-6 lg:px-8 lg:pt-8 lg:pb-12">
            <div className="mx-auto max-w-6xl">
              <VerifyEmailNotice className="mb-6" />
              {children}
            </div>
          </main>
        )}
      </div>

      <Suspense>
        <WaitingAlert arrivals={arrivals} onDismiss={dismiss} />
      </Suspense>
      <BottomBar waiting={waiting} onMenu={() => setMenuOpen(true)} />
      <Sheet open={menuOpen} onOpenChange={setMenuOpen} side="left" title="Menu" bare>
        <div className="flex h-14 items-center border-b border-line px-5">
          <BrandLogo />
        </div>
        <NavList waiting={waiting} onNavigate={() => setMenuOpen(false)} />
      </Sheet>
    </div>
  );
}

/** Same outline as the real shell, so nothing jumps when the session arrives. */
export function ShellSkeleton() {
  return (
    <div role="status" className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <span className="sr-only">Loading</span>
      <div className="h-dvh border-r border-line bg-surface max-lg:hidden">
        <div className="flex h-14 items-center border-b border-line px-5">
          <BrandLogo />
        </div>
        <div className="grid gap-5 px-5 py-6">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="w-32" />
          ))}
        </div>
      </div>
      <div>
        <div className="flex h-14 items-center border-b border-line bg-surface px-4 sm:px-6 lg:px-8">
          <Skeleton className="w-36" />
        </div>
        <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-8 lg:pt-8">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="mt-8 h-40 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}
