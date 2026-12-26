import { headers } from "next/headers";
import { isHexColor, readableInk } from "./brand-color";

/** What a white-label deployment can change without a rebuild. */
export interface Brand {
  name: string;
  logoUrl: string | null;
  color: string;
  supportEmail: string | null;
}

export const DEFAULT_COLOR = "#0b5d4a";

/** Server only: reads the environment on every request, so a restart is enough to rebrand. */
export function getBrand(env: Record<string, string | undefined> = process.env): Brand {
  const color = env.BRAND_COLOR?.trim() ?? "";
  return {
    name: env.BRAND_NAME?.trim() || "BizOS AI",
    logoUrl: env.BRAND_LOGO_URL?.trim() || null,
    color: isHexColor(color) ? color.toLowerCase() : DEFAULT_COLOR,
    supportEmail: env.BRAND_SUPPORT_EMAIL?.trim() || null,
  };
}

/** CSS variables for <html>. Every primary shade in globals.css derives from these. */
export function brandStyle(brand: Brand): Record<string, string> {
  const ink = readableInk(brand.color);
  return {
    "--brand": brand.color,
    "--brand-ink": ink,
    // Hover must move away from the text colour, or it would lose contrast.
    "--brand-hover-mix": ink === "#ffffff" ? "#000" : "#fff",
  };
}

/** Public address of this site: APP_URL when set, otherwise the address being visited. */
export async function getAppUrl(): Promise<string> {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const protocol = list.get("x-forwarded-proto")?.split(",")[0] ?? "http";
  return `${protocol}://${host}`;
}
