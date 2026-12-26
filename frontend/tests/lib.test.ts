import { describe, expect, it } from "vitest";
import { getBrand, DEFAULT_COLOR } from "@/lib/brand";
import { contrastRatio, readableInk } from "@/lib/brand-color";
import { formatPercent, formatRelative, normalizeUrl, plural } from "@/lib/format";
import { safeNext } from "@/lib/navigation";
import { can } from "@/lib/permissions";

describe("brand", () => {
  it("has working defaults and ignores a broken colour", () => {
    expect(getBrand({})).toEqual({ name: "BizOS AI", logoUrl: null, color: DEFAULT_COLOR, supportEmail: null });
    expect(getBrand({ BRAND_NAME: "Acme", BRAND_COLOR: "red; }" })).toMatchObject({ name: "Acme", color: DEFAULT_COLOR });
  });

  it("always picks readable text for the brand colour", () => {
    for (const color of ["#0b5d4a", "#ffd400", "#ffffff", "#000000", "#ff5a1f", "#777777", "#2f6bff", "#e91e63"]) {
      expect(contrastRatio(color, readableInk(color))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("format", () => {
  const now = new Date("2026-05-10T12:00:00Z");

  it("writes recent times in words", () => {
    expect(formatRelative("2026-05-10T11:59:40Z", now)).toBe("just now");
    expect(formatRelative("2026-05-10T11:55:00Z", now)).toBe("5 minutes ago");
    expect(formatRelative("2026-05-10T09:00:00Z", now)).toBe("3 hours ago");
    expect(formatRelative("2026-05-09T11:00:00Z", now)).toBe("yesterday");
  });

  it("does not invent a rate without data", () => {
    expect(formatPercent(null)).toBe("–");
    expect(formatPercent(0.836)).toBe("84%");
    expect(plural(1, "lead")).toBe("1 lead");
  });

  it("accepts web addresses the way people type them", () => {
    expect(normalizeUrl("meera.in")).toBe("https://meera.in/");
    expect(normalizeUrl(" http://shop.example.com/a ")).toBe("http://shop.example.com/a");
    for (const bad of ["", "meera", "ftp://x.com", "a b.com", "javascript:alert(1)"]) expect(normalizeUrl(bad)).toBeNull();
  });
});

describe("safety and roles", () => {
  it("only follows paths on this site after login", () => {
    expect(safeNext("/leads?page=2")).toBe("/leads?page=2");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "", null]) expect(safeNext(bad)).toBe("/overview");
  });

  it("matches the contract's roles", () => {
    expect(can("owner", "manage_billing")).toBe(true);
    expect(can("admin", "manage_billing")).toBe(false);
    expect(can("admin", "edit_knowledge")).toBe(true);
    expect(can("agent", "edit_knowledge")).toBe(false);
    expect(can(null, "install")).toBe(false);
  });
});
