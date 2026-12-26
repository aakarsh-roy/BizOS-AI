type Rgb = [number, number, number];

export const DEFAULT_COLOR = "#1f5fbf";

export function normalizeHex(value: unknown): string {
  const v = String(value ?? "").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  return short ? `#${short.slice(1).map((c) => c + c).join("")}` : DEFAULT_COLOR;
}

const parse = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

const luminance = (hex: string) => {
  const [r, g, b] = parse(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function mix(a: string, b: string, amount: number): string {
  const to = parse(b);
  return `#${parse(a)
    .map((c, i) => Math.round(c + (to[i] - c) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** White when it is readable (AA), otherwise whichever of white and black reads better. */
export function textOn(background: string): string {
  if (contrast("#ffffff", background) >= 4.5) return "#ffffff";
  return contrast("#000000", background) >= contrast("#ffffff", background) ? "#000000" : "#ffffff";
}

/** The colour itself, moved towards black or white only as far as the target ratio needs. */
export function readable(color: string, background: string, ratio = 4.5): string {
  const target = luminance(background) > 0.18 ? "#000000" : "#ffffff";
  for (let step = 0; step <= 20; step++) {
    const candidate = mix(color, target, step / 20);
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return target;
}

/** Each entry becomes a CSS variable of the same name. */
export interface Palette {
  accent: string;
  /** Text on the accent colour. */
  on: string;
  hover: string;
  /** The accent as readable text on the panel. */
  ink: string;
  edge: string;
}

export const SURFACE = { light: "#ffffff", dark: "#17191c" };
/** The tinted background behind answers. Coloured text must stay readable on it too. */
export const SUBTLE = { light: "#f3f4f6", dark: "#23262b" };

export function palette(color: string, dark: boolean): Palette {
  const accent = normalizeHex(color);
  const mode = dark ? "dark" : "light";
  const on = textOn(accent);
  return {
    accent,
    on,
    // Move away from the text colour so hover never lowers contrast.
    hover: mix(accent, on === "#ffffff" ? "#000000" : "#ffffff", 0.12),
    ink: readable(accent, SUBTLE[mode]),
    // A brand colour close to the panel colour needs an outline to stay visible.
    edge: contrast(accent, SURFACE[mode]) < 1.6 ? (dark ? "#6d747d" : "#8a9099") : accent,
  };
}
