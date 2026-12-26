import type { PartialConfig, WidgetConfig } from "./types";

const DEFAULTS: WidgetConfig = {
  name: "Assistant",
  welcome_message: "",
  appearance: { color: "", position: "right", theme: "light", logo_url: null },
  suggested_questions: [],
  greeting: { enabled: false, delay_seconds: 0, text: "" },
  consent: { enabled: false, text: "", privacy_url: null },
  actions: { leads: false, tickets: false, handoff: false },
  booking_url: null,
  whatsapp_number: null,
  powered_by: null,
  away: { active: false, message: "" },
  handoff: false,
};

/** An absolute http(s) address, or null. */
export function webUrl(value: string | null | undefined, base?: string): string | null {
  try {
    const url = new URL(value || "", base);
    return value && /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Fill gaps and clean addresses, so the rest of the widget can trust every field. */
export function normalizeConfig(given: PartialConfig, base?: string): WidgetConfig {
  const c = { ...DEFAULTS } as Record<string, unknown>;
  for (const [key, value] of Object.entries(given)) {
    if (value === null || value === undefined) continue;
    const start = c[key];
    c[key] = start && typeof start === "object" && !Array.isArray(start) ? { ...start, ...(value as object) } : value;
  }
  const config = c as unknown as WidgetConfig;
  const { appearance, consent } = config;
  const logo = appearance.logo_url;
  return {
    ...config,
    name: config.name || DEFAULTS.name,
    appearance: { ...appearance, logo_url: /^data:image\/(png|jpeg|webp);/.test(logo ?? "") ? logo : webUrl(logo, base) },
    consent: { ...consent, privacy_url: webUrl(consent.privacy_url) },
    suggested_questions: config.suggested_questions.filter((q) => q.trim()).slice(0, 4),
    booking_url: webUrl(config.booking_url),
    whatsapp_number: (config.whatsapp_number ?? "").replace(/\D/g, "").replace(/^0+/, "") || null,
  };
}
