import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { buttonClass } from "@/components/ui/button-styles";
import { showPricing } from "@/lib/pricing";
import { getPublicInfo } from "@/lib/public-info";

export async function siteLinks() {
  const { demoBotId } = await getPublicInfo();
  return [
    { href: "/#how", label: "How it works" },
    { href: "/#features", label: "Features" },
    ...(demoBotId ? [{ href: "/#demo", label: "Live demo" }] : []),
    ...(showPricing() ? [{ href: "/#pricing", label: "Pricing" }] : []),
    { href: "/#faq", label: "Questions" },
  ];
}

export async function SiteHeader() {
  const { signupEnabled } = await getPublicInfo();
  const links = await siteLinks();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex min-w-0">
          <BrandLogo />
        </Link>
        <nav aria-label="Main" className="hidden gap-6 text-sm font-medium whitespace-nowrap text-muted lg:flex">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="py-2 hover:text-ink">
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1.5">
          <Link href="/login" className={buttonClass({ variant: signupEnabled ? "ghost" : "primary" })}>
            Log in
          </Link>
          {signupEnabled && (
            <Link href="/register" className={buttonClass()}>
              Start free
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
