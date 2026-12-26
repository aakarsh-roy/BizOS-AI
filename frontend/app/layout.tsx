import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import type { CSSProperties, ReactNode } from "react";
import { BrandProvider } from "@/components/brand";
import { ThemeProvider } from "@/components/theme";
import { ToastProvider } from "@/components/ui/toast";
import { brandStyle, getAppUrl, getBrand } from "@/lib/brand";
import { fontVariables } from "@/lib/fonts";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const brand = getBrand();
  const title = `${brand.name}: a chatbot that knows your business`;
  const description =
    "Give it your website and documents. It answers customer questions, shows where each answer came from, and passes the chat to you when a person is needed.";
  return {
    metadataBase: new URL(await getAppUrl()),
    title: { default: title, template: `%s | ${brand.name}` },
    description,
    applicationName: brand.name,
    icons: brand.logoUrl
      ? { icon: brand.logoUrl }
      : { icon: { url: "/icon.svg", type: "image/svg+xml" }, apple: "/apple-icon" },
    openGraph: { type: "website", siteName: brand.name, title, description },
    twitter: { card: "summary_large_image", title, description },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1314" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const brand = getBrand();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme} className={fontVariables} style={brandStyle(brand) as CSSProperties}>
      <body>
        <BrandProvider brand={brand}>
          <ThemeProvider initial={theme}>
            <ToastProvider>{children}</ToastProvider>
          </ThemeProvider>
        </BrandProvider>
      </body>
    </html>
  );
}
