import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { buttonClass } from "@/components/ui/button-styles";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-start justify-center px-4 py-16">
      <Link href="/">
        <BrandLogo />
      </Link>
      <h1 className="mt-10 text-2xl font-semibold tracking-tight">There&apos;s nothing at this address</h1>
      <p className="mt-2 text-muted">The page may have moved, or the link has a typing mistake.</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link href="/overview" className={buttonClass()}>
          Go to your workspace
        </Link>
        <Link href="/" className={buttonClass({ variant: "secondary" })}>
          Home page
        </Link>
      </div>
    </main>
  );
}
