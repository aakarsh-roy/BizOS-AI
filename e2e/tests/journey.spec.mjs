import { expect, test } from "@playwright/test";
import { SITES, watchErrors, Widget } from "./helpers.mjs";

/* One owner, one visitor, from sign-up to a live handoff on another website. */
test("sign-up to live chat on a customer's website", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const main = page.getByRole("main");

  await test.step("sign up", async () => {
    await page.goto("/register");
    await page.getByLabel("Your name").fill("Leela Rao");
    await page.getByLabel("Email").fill("leela@neelpottery.example");
    await page.getByLabel("Password", { exact: true }).fill("blue-clay-2026");
    await page.getByRole("button", { name: /create/i }).click();
    await expect(page).toHaveURL(/onboarding/);
  });

  await test.step("import the website", async () => {
    await page.getByLabel("Business name").fill("Neel Pottery");
    await page.getByLabel("Website", { exact: true }).fill("http://127.0.0.1:8300/shop");
    await page.getByRole("button", { name: "Read my website" }).click();
    await expect(main.getByRole("heading", { name: "Your chatbot can answer questions now" })).toBeVisible({ timeout: 40_000 });
  });

  await test.step("upload a file", async () => {
    await page.getByRole("tab", { name: "Upload files" }).click();
    await page.locator('input[type="file"]').setInputFiles({ name: "Kiln hire.txt", mimeType: "text/plain", buffer: Buffer.from("Kiln hire\n\nHiring the kiln costs ₹900 per firing. Book it two days ahead.") });
    await expect(main.getByText("Kiln hire.txt").first()).toBeVisible();
    await expect(main.getByText(/ready/i).nth(1)).toBeVisible({ timeout: 40_000 });
    await main.getByRole("button", { name: "Continue", exact: true }).click();
  });

  await test.step("name it", async () => {
    await main.getByLabel("Name", { exact: true }).fill("Neel");
    await main.getByRole("button", { name: /save/i }).click();
    await expect(page).toHaveURL(/step=test/);
  });

  await test.step("grounded answers with a source, from the website and from the file", async () => {
    const ask = async (q) => {
      await main.getByLabel("Your question").fill(q);
      await main.getByLabel("Your question").press("Enter");
    };
    await ask("How much is a wheel throwing class?");
    await expect(main.getByText(/1,450/).filter({ visible: true }).first()).toBeVisible();
    await expect(main.getByText("Classes").filter({ visible: true }).first()).toBeVisible();
    await ask("What does kiln hire cost?");
    await expect(main.getByText(/₹900/).filter({ visible: true }).first()).toBeVisible();
    await ask("Do you sell wooden furniture?");
    await expect(main.getByText(/don't have that information/i).first()).toBeVisible();
    await main.getByRole("button", { name: /continue/i }).click();
  });

  let bot;
  await test.step("copy the snippet", async () => {
    const code = await main.getByLabel("Code for your website").innerText();
    bot = code.match(/data-bot="([^"]+)"/)[1];
    expect(code).toContain("/widget.js");
  });

  const visitorContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const visitor = await visitorContext.newPage();
  const chat = new Widget(visitor);
  await test.step("a visitor on the customer's website gets an answer", async () => {
    await visitor.goto(`${SITES}/plain?bot=${bot}`);
    await chat.open();
    await chat.say("Do you ship across India? How many days?");
    await chat.expectReply(/6 working days/);
  });

  await test.step("the dashboard sees the installation", async () => {
    await main.getByRole("button", { name: /later|open my workspace/i }).click();
    await expect(page).toHaveURL(/overview/);
    await page.goto("/install");
    await expect(main.getByText(/localhost:8300/).first()).toBeVisible();
  });

  await test.step("lead", async () => {
    await chat.say("I am interested in a bulk order");
    await chat.expectReply(/name and email/i);
    await chat.say("My name is Arjun Mehta, arjun@example.com");
    await chat.expectReply(/details are saved/i);
    await page.goto("/leads");
    await expect(main.getByText("Arjun Mehta").filter({ visible: true }).first()).toBeVisible();
  });

  await test.step("ticket", async () => {
    await chat.say("I want to raise a complaint");
    await chat.expectReply(/describe the problem/i);
    await chat.say("Two cups arrived cracked in my parcel yesterday");
    await chat.expectReply(/T-1001/);
    await page.goto("/tickets");
    await expect(main.getByText(/cracked/).filter({ visible: true }).first()).toBeVisible();
  });

  await test.step("handoff: the owner joins and both sides see each other", async () => {
    await chat.say("I want to talk to a real person");
    await chat.expectReply(/person will reply/i);
    await page.goto("/inbox?status=waiting");
    await main.getByText("Arjun Mehta").first().click();
    await main.getByRole("button", { name: "Take over" }).click();
    await main.getByLabel(/^Reply to/).fill("Hello Arjun, Leela here. We will send new cups today.");
    await main.getByRole("button", { name: "Send", exact: true }).click();
    await chat.expectReply(/new cups today/);
    await chat.say("Thank you Leela!");
    await expect(main.getByText("Thank you Leela!").first()).toBeVisible();
    await main.getByRole("button", { name: "More actions" }).or(main.getByRole("button", { name: "Hand back to the chatbot" })).first().click();
    const back = page.getByRole("menuitem", { name: /hand back/i });
    if (await back.isVisible().catch(() => false)) await back.click();
    await chat.say("How much is a wheel throwing class?");
    await chat.expectReply(/1,450/);
  });

  expect(errors).toEqual([]);
  await visitorContext.close();
});
