import { expect, test } from "@playwright/test";
import { demoBot, login, SITES, watchErrors, Widget } from "./helpers.mjs";

for (const kind of ["plain", "hostile", "react"]) {
  test(`answers with a source on a ${kind} page from another origin`, async ({ page, request }) => {
    const errors = watchErrors(page);
    await page.goto(`${SITES}/${kind}?bot=${await demoBot(request)}`);
    const chat = new Widget(page);
    await chat.open();
    await chat.say("What does a basic service cost?");
    await chat.expectReply(/699/);
    await chat.dialog.getByRole("button", { name: /repairs and servicing/i }).last().click();
    await expect(chat.dialog.getByRole("link", { name: /open page/i }).filter({ visible: true }).first()).toHaveAttribute("href", /demo-store\/repairs/);
    // Looks the same whatever the page's own styles are.
    const box = await chat.dialog.boundingBox();
    expect(box.width).toBeGreaterThan(330);
    expect(await chat.input.evaluate((el) => getComputedStyle(el).textTransform)).toBe("none");
    expect(errors).toEqual([]);
  });
}

test("leaves the host page alone", async ({ page, request }) => {
  const url = `${SITES}/plain?bot=`;
  const read = () => page.evaluate(() => ({ font: getComputedStyle(document.body).font, own: document.querySelector("#own").getBoundingClientRect().toJSON(), height: document.body.scrollHeight, styles: document.styleSheets.length }));
  await page.goto(`${SITES}/plain?bot=does-not-exist`);
  await page.waitForTimeout(800);
  const before = await read();
  await page.goto(url + (await demoBot(request)));
  await expect(page.getByRole("button", { name: "Open chat" })).toBeVisible();
  expect(await read()).toEqual(before);
});

test("continues the conversation after a reload, and can start over", async ({ page, request }) => {
  await page.goto(`${SITES}/plain?bot=${await demoBot(request)}`);
  const chat = new Widget(page);
  await chat.open();
  await chat.say("Is there car parking?");
  await chat.expectReply(/no car parking/i);
  await page.reload();
  const again = new Widget(page);
  // On a wide screen the panel is open again. On a phone it would cover the whole page, so it waits for a tap.
  if (page.viewportSize().width <= 480) await again.open();
  await again.expectReply(/no car parking/i);
  await again.dialog.getByRole("button", { name: "More options" }).click();
  await again.dialog.getByRole("button", { name: "Start a new conversation" }).click();
  await expect(again.dialog.getByText(/no car parking/i).filter({ visible: true })).toHaveCount(0);
});

test("collects a lead, a ticket and asks for a person", async ({ page, request }) => {
  await page.goto(`${SITES}/plain?bot=${await demoBot(request)}`);
  const chat = new Widget(page);
  await chat.open();
  await chat.say("I am interested in buying a bike");
  await chat.expectReply(/name and email/i);
  await chat.say("My name is Tara Nair, tara@example.com");
  await chat.expectReply(/your details are saved/i);
  await chat.say("I want to raise a complaint");
  await chat.expectReply(/describe the problem/i);
  await chat.say("The bell on my new bike is broken since Monday");
  await chat.expectReply(/T-\d{4}/);
  await chat.say("Can I talk to a real person?");
  await chat.expectReply(/a person will reply/i);
});

test("fills the phone screen and works with the keyboard only", async ({ browser, request }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`${SITES}/plain?bot=${await demoBot(request)}`);
  const launcher = page.getByRole("button", { name: "Open chat" });
  await launcher.focus();
  await page.keyboard.press("Enter");
  const chat = new Widget(page);
  await expect(chat.input).toBeVisible();
  const box = await chat.dialog.boundingBox();
  expect([Math.round(box.x), Math.round(box.width), Math.round(box.height)]).toEqual([0, 360, 740]);
  await page.keyboard.press("Escape");
  await expect(chat.dialog).toBeHidden();
  await expect(launcher).toBeFocused();
  await context.close();
});

test("a reply from the team arrives even when the visitor did not ask for a person", async ({ page, request, browser }) => {
  await page.goto(`${SITES}/plain?bot=${await demoBot(request)}`);
  const chat = new Widget(page);
  await chat.open();
  await chat.say("Do you repair tandems from Zurich?");
  await chat.expectReply(/don't have that information/i);
  const context = await browser.newContext();
  const owner = await context.newPage();
  await login(owner);
  await owner.goto("/inbox");
  await owner.getByRole("main").getByText("Do you repair tandems from Zurich?").first().click();
  await owner.getByRole("button", { name: "Take over" }).click();
  await owner.getByLabel(/^Reply to/).fill("Yes, we do tandems too.");
  await owner.getByRole("button", { name: "Send", exact: true }).click();
  await chat.expectReply(/we do tandems too/);
  await context.close();
});
