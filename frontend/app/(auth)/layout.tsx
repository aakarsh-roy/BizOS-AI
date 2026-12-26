import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand";
import { ThemeMenu } from "@/components/theme-menu";
import { getBrand } from "@/lib/brand";

export default function AuthLayout({ children }: { children: ReactNode }) {
  const { supportEmail } = getBrand();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center justify-between px-4 sm:px-8">
        <Link href="/" className="flex min-w-0">
          <BrandLogo />
        </Link>
        <ThemeMenu />
      </header>
      <main className="flex flex-1 flex-col items-center px-4 pt-6 pb-16 sm:pt-[9vh]">
        <div className="w-full max-w-md rounded-lg border border-line bg-surface p-5 sm:p-8">{children}</div>
      </main>
      <footer className="flex flex-wrap justify-center gap-x-5 gap-y-2 px-4 pb-6 text-sm text-muted">
        <Link href="/privacy" className="py-1 hover:text-ink hover:underline">
          Privacy
        </Link>
        <Link href="/terms" className="py-1 hover:text-ink hover:underline">
          Terms
        </Link>
        {supportEmail && (
          <a href={`mailto:${supportEmail}`} className="py-1 hover:text-ink hover:underline">
            Get help
          </a>
        )}
      </footer>
    </div>
  );
}
