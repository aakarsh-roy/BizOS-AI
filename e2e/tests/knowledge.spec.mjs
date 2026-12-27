import { expect, test } from "@playwright/test";
import { demoBot, login, SITES, watchErrors, Widget } from "./helpers.mjs";

test("an unanswered question is answered once and known from then on", async ({ page, browser, request }) => {
  const errors = watchErrors(page);
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`${SITES}/plain?bot=${await demoBot(request)}`);
  const chat = new Widget(visitor);
  await chat.open();
  await chat.say("Do you sell unicycles?");
  await chat.expectReply(/don't have that information/i);

  await login(page);
  await page.goto("/knowledge?tab=gaps");
  const row = page.getByRole("listitem").filter({ hasText: "Do you sell unicycles?" }).first();
  await row.getByRole("button", { name: "Add an answer" }).click();
  const form = page.getByRole("dialog", { name: "Add an answer" });
  await form.getByLabel("Your answer").fill("Yes, unicycles cost ₹7,250.");

  // Leaving by accident does not lose the text.
  await page.keyboard.press("Escape");
  const ask = page.getByRole("dialog", { name: "Discard what you typed?" }).or(page.getByRole("alertdialog", { name: "Discard what you typed?" }));
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(form.getByLabel("Your answer")).toHaveValue("Yes, unicycles cost ₹7,250.");
  await form.getByRole("button", { name: "Add answer" }).click();
  await expect(row).toHaveCount(0);

  await expect(async () => {
    await chat.say("Do you sell unicycles?");
    await expect(chat.dialog.getByText(/7,250/).filter({ visible: true }).last()).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
  expect(errors).toEqual([]);
  await context.close();
});
