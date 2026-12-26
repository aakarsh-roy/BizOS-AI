import { expect } from "@playwright/test";

export const SITES = "http://localhost:8300";
export const DEMO = { email: "demo@example.com", password: "demo-password-1" };

export async function login(page, { email, password } = DEMO) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /log in/i }).click();
  await expect(page).toHaveURL(/overview/);
}

export async function demoBot(request) {
  return (await (await request.get("/api/public/brand")).json()).demo_bot_id;
}

/** The chat widget as a visitor uses it. */
export class Widget {
  constructor(page) {
    this.page = page;
    this.dialog = page.getByRole("dialog", { name: /chat with/i });
    this.input = this.dialog.getByRole("textbox", { name: /type your message/i });
  }
  async open() {
    await this.page.getByRole("button", { name: "Open chat" }).click();
    await expect(this.input).toBeVisible();
  }
  async say(text) {
    await this.input.fill(text);
    await this.input.press("Enter");
  }
  async expectReply(pattern) {
    await expect(this.dialog.getByText(pattern).filter({ visible: true }).last()).toBeVisible();
  }
}

/** Fails the test on any console error or uncaught exception. */
export function watchErrors(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}
