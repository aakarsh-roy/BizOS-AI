import Link from "next/link";
import { BrandLogo } from "@/components/brand";
import { getBrand } from "@/lib/brand";
import { siteLinks } from "./site-header";

export async function SiteFooter() {
  const { name, supportEmail } = getBrand();
  const links = await siteLinks();
  const link = "inline-block py-1 hover:text-ink hover:underline";
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm text-muted sm:grid-cols-[1fr_auto_auto] sm:gap-16 sm:px-6">
        <div>
          <BrandLogo className="text-ink" />
          <p className="mt-3 max-w-xs">A chatbot that answers from your own website and files, and calls you when it should.</p>
        </div>
        <nav aria-label="Product">
          <ul>
            {links.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={link}>
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Company">
          <ul>
            <li>
              <Link href="/privacy" className={link}>
                Privacy
              </Link>
            </li>
            <li>
              <Link href="/terms" className={link}>
                Terms
              </Link>
            </li>
            {supportEmail && (
              <li>
                <a href={`mailto:${supportEmail}`} className={link}>
                  Contact us
                </a>
              </li>
            )}
          </ul>
        </nav>
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-6xl px-4 py-5 text-sm text-subtle sm:px-6">
          © {new Date().getFullYear()} {name}
        </p>
      </div>
    </footer>
  );
}
