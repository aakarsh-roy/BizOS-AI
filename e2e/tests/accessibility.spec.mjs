import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { login } from "./helpers.mjs";

const PUBLIC = ["/", "/login", "/register", "/forgot-password", "/privacy", "/terms"];
const PRIVATE = ["/overview", "/inbox", "/leads", "/tickets", "/knowledge", "/knowledge?tab=gaps", "/chatbot", "/analytics", "/install", "/settings", "/settings/workspace", "/settings/team",
  "/settings/notifications", "/settings/privacy", "/settings/connections", "/settings/billing", "/settings/activity"];

async function check(page, path) {
  await page.goto(path);
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator('[role="status"]:has-text("Loading")')).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3)}`);
  expect.soft(bad, `${path}`).toEqual([]);
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} scrolls sideways`).toBe(true);
}

for (const colorScheme of ["light", "dark"]) {
  for (const width of [360, 1440]) {
    test(`no serious accessibility problem, ${colorScheme}, ${width} px`, async ({ browser }) => {
      test.setTimeout(300_000);
      const context = await browser.newContext({ colorScheme, viewport: { width, height: 900 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      for (const path of PUBLIC) await check(page, path);
      await login(page);
      for (const path of PRIVATE) await check(page, path);
      await context.close();
    });
  }
}
