// Drives the built widget in a real browser against mock-server.mjs.
//   node widget/dev/mock-server.mjs &   node widget/dev/drive.mjs [screenshot folder]
// Needs Playwright; a global installation is enough.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const load = createRequire(import.meta.url);
let playwright;
try {
  playwright = load("playwright");
} catch {
  playwright = load(path.join(execSync("npm root -g").toString().trim(), "playwright"));
}
const shots = process.argv[2] ?? "";
const only = process.argv[3] ?? "";
if (shots) mkdirSync(shots, { recursive: true });
const PAGE = "http://localhost:4100";
const API = "http://localhost:4101/api";
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const DESKTOP = { viewport: { width: 1440, height: 900 } };

const browser = await playwright.chromium.launch();
let failed = 0;

async function scenario(name, options, run) {
  if (only && !name.includes(only)) return;
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_INTERNET/.test(m.text()) && problems.push(`console: ${m.text()}`));
  page.setDefaultTimeout(8000);
  const shot = (n) => shots && page.screenshot({ path: path.join(shots, `${n}.png`) });
  try {
    await run(page, shot, context);
    assert.deepEqual(problems, []);
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${String(e.stack).split("\n").slice(0, 9).join("\n      ")}`);
    await page.screenshot({ path: path.join(shots || "/tmp", `fail-${name.replace(/\W+/g, "-")}.png`) }).catch(() => {});
  }
  await context.close();
}

const launcher = (p) => p.locator(".launcher");
const input = (p) => p.locator(".compose textarea");
const bot = (p) => p.locator(".msg.bot");
const answered = (p) => p.locator(".rate").last().waitFor();
const open = async (p, bot = "demo", extra = "") => {
  await p.goto(`${PAGE}/plain.html?bot=${bot}${extra}`);
  await launcher(p).click();
  await p.locator(".open .panel").waitFor();
  await p.waitForTimeout(250);
};
const ask = async (p, text) => {
  await input(p).fill(text);
  await input(p).press("Enter");
};
const focused = (p) => p.evaluate(() => {
  const el = document.activeElement?.shadowRoot?.activeElement ?? document.activeElement;
  return el.getAttribute("aria-label") || el.className || el.id || el.tagName;
});
const calls = async (route) => (await (await fetch(`${API}/dev/log`)).json()).filter((x) => x.route === route);

for (const [device, options] of [["phone", PHONE], ["desktop", DESKTOP]]) {
  await scenario(`${device}: greeting, chat, citations, feedback, reload`, options, async (p, shot) => {
    await p.goto(`${PAGE}/plain.html`);
    await p.locator(".greeting").waitFor();
    await p.waitForTimeout(250);
    await shot(`${device}-greeting`);
    await p.locator(".greeting .say").click();
    await p.waitForTimeout(250);
    await shot(`${device}-welcome`);
    await p.locator(".suggest button").first().click();
    await p.locator(".working").waitFor();
    await shot(`${device}-working`);
    await answered(p);
    await p.waitForTimeout(100);
    await shot(`${device}-answer`);
    assert.equal(await bot(p).last().locator("table td").count(), 6);
    const link = bot(p).last().locator(".bubble a");
    assert.equal(await link.getAttribute("rel"), "noopener nofollow ugc");
    await bot(p).last().locator("button.cite").last().click();
    assert.equal(await p.locator(".excerpt:visible").count(), 1);
    await shot(`${device}-source`);
    const up = p.locator(".rate .up");
    await up.click();
    assert.equal(await up.getAttribute("aria-pressed"), "true");
    await p.locator(".rate .down").click();
    assert.equal(await up.getAttribute("aria-pressed"), "false");
    await p.waitForTimeout(100);
    assert.equal((await calls("POST /widget/feedback")).at(-1).body.rating, "down");
    await p.reload();
    if (device === "phone") {
      assert.equal(await p.locator(".open").count(), 0);
      await launcher(p).click();
    }
    await p.locator(".rate .down[aria-pressed=true]").waitFor();
    assert.equal(await p.locator(".msg.visitor").count(), 1);
    assert.equal(await p.locator(".greeting").count(), 0);
  });

  for (const theme of ["dark", "yellow", "yellow+dark", "black+dark", "white", "logo+left"]) {
    await scenario(`${device}: look ${theme}`, options, async (p, shot) => {
      await open(p, encodeURIComponent(theme));
      await ask(p, "How long does delivery take?");
      await answered(p);
      await shot(`${device}-look-${theme}`);
      await p.locator(".head .icon").last().click();
      await p.waitForTimeout(250);
      await shot(`${device}-launcher-${theme}`);
    });
  }

  await scenario(`${device}: menu, delete my data, new conversation`, options, async (p, shot) => {
    await open(p);
    await ask(p, "Hello");
    await answered(p);
    await p.getByLabel("More options").click();
    await shot(`${device}-menu`);
    await p.getByText("Start a new conversation").click();
    await p.locator(".suggest").waitFor();
    assert.equal(await p.locator(".msg.visitor").count(), 0);
    await ask(p, "Again");
    await answered(p);
    await p.getByLabel("More options").click();
    await p.getByText("Delete my data").click();
    await shot(`${device}-delete`);
    await p.getByRole("button", { name: "Delete", exact: true }).click();
    await p.getByText("Your data has been deleted.").waitFor();
    assert.equal(await p.evaluate(() => Object.keys(localStorage).filter((k) => /resume|seen/.test(k)).length), 0);
    await ask(p, "After deleting");
    await answered(p);
  });

  await scenario(`${device}: contact form`, options, async (p, shot) => {
    await open(p, "away");
    await p.getByText("Talk to a person").click();
    await p.locator("form.card").waitFor();
    await p.locator("form.card .primary").click();
    await shot(`${device}-form-errors`);
    assert.equal(await p.locator(".problem:visible").count(), 3);
    await p.getByLabel("Name").fill("Asha");
    await p.getByLabel("Email").fill("invalid@example.com");
    await p.locator("form.card").getByLabel("Message").fill("Please call me");
    await p.locator("form.card .primary").click();
    await p.getByText("This email address does not exist.").waitFor();
    await p.getByLabel("Email").fill("asha@example.com");
    await p.locator("form.card .primary").click();
    await p.getByText("Reference: T-1043").waitFor();
    await shot(`${device}-form-sent`);
  });

  await scenario(`${device}: consent before the first message`, options, async (p, shot) => {
    await open(p, "consent");
    await shot(`${device}-consent`);
    const before = (await calls("POST /widget/chat")).length;
    await p.locator(".suggest button").first().click();
    await p.waitForTimeout(200);
    assert.equal((await calls("POST /widget/chat")).length, before);
    await p.getByText("Agree and continue").click();
    await answered(p);
    await p.reload();
    if (device === "phone") await launcher(p).click();
    await input(p).waitFor();
  });

  await scenario(`${device}: Hindi`, options, async (p, shot) => {
    await open(p, "demo", "&lang=hi");
    assert.equal(await input(p).getAttribute("placeholder"), "अपना संदेश लिखें");
    await shot(`${device}-hindi`);
  });

  await scenario(`${device}: hostile styles and right-to-left page`, options, async (p, shot) => {
    await p.goto(`${PAGE}/hostile-css.html`);
    await launcher(p).click();
    await ask(p, "How long does delivery take?");
    await answered(p);
    await shot(`${device}-hostile`);
    const look = await p.evaluate(() => {
      const r = document.querySelector("[data-bizchat]").shadowRoot;
      const s = getComputedStyle(r.querySelector(".bubble"));
      const b = r.querySelector(".panel").getBoundingClientRect();
      return [s.fontSize, s.letterSpacing, s.textTransform, s.color, s.direction, Math.round(b.width)].join();
    });
    assert.equal(look, `15px,normal,none,rgb(27, 30, 34),ltr,${device === "phone" ? 360 : 392}`);
  });
}

await scenario("phone: full screen, keyboard, scroll lock, focus trap", PHONE, async (p, shot) => {
  await p.goto(`${PAGE}/plain.html`);
  await launcher(p).waitFor();
  await p.evaluate(() => scrollTo(0, 300));
  await launcher(p).click();
  await p.waitForTimeout(250);
  const box = await p.locator(".panel").boundingBox();
  assert.deepEqual([box.x, box.y, box.width, box.height].map(Math.round), [0, 0, 360, 740]);
  assert.equal(await p.locator(".panel").getAttribute("aria-modal"), "true");
  assert.equal(await p.evaluate(() => getComputedStyle(document.body).position), "fixed");
  // A keyboard shrinks the visual viewport. Chromium cannot show one here, so act it out.
  await p.evaluate(() => {
    Object.defineProperty(visualViewport, "height", { configurable: true, value: 420 });
    visualViewport.dispatchEvent(new Event("resize"));
  });
  const field = await p.locator(".compose").boundingBox();
  assert.ok(field.y + field.height <= 420, "input stays above the keyboard");
  await shot("phone-keyboard");
  for (let i = 0; i < 30; i++) {
    await p.keyboard.press("Tab");
    assert.equal(await p.evaluate(() => document.activeElement.hasAttribute("data-bizchat")), true, "focus stays inside");
  }
  await p.locator(".head .icon").last().click();
  assert.equal(await p.evaluate(() => Math.round(scrollY)), 300);
  assert.equal(await p.evaluate(() => document.body.hasAttribute("style")), false);
});

await scenario("keyboard only", DESKTOP, async (p) => {
  await p.goto(`${PAGE}/plain.html`);
  await launcher(p).waitFor();
  await p.evaluate(() => document.addEventListener("keydown", (e) => (window.leaked = (window.leaked ?? "") + e.key)));
  await p.locator("#host-button").focus();
  await p.keyboard.press("Enter");
  assert.equal(await focused(p), "Type your message");
  await p.evaluate(() => (window.leaked = ""));
  await p.keyboard.type("Line one");
  await p.keyboard.press("Shift+Enter");
  await p.keyboard.type("line two");
  assert.equal(await input(p).inputValue(), "Line one\nline two");
  await p.keyboard.press("Enter");
  await answered(p);
  assert.equal(await p.locator(".msg.visitor .bubble").innerText(), "Line one\nline two");
  assert.equal(await p.evaluate(() => window.leaked), "", "typing does not reach page shortcuts");
  // Walk back from the input to the menu and use it.
  for (let i = 0; i < 40 && (await focused(p)) !== "More options"; i++) await p.keyboard.press("Shift+Tab");
  assert.equal(await focused(p), "More options");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  assert.equal(await p.locator("[role=alertdialog]").count(), 1);
  assert.equal(await focused(p), "btn", "Cancel has focus first");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("[role=alertdialog]").count(), 0);
  assert.equal(await focused(p), "More options");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".open").count(), 0);
  assert.equal(await focused(p), "host-button", "focus returns to the opener");
  await p.keyboard.press("Tab");
  while ((await focused(p)) !== "Open chat") await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  assert.equal(await focused(p), "Type your message");
  await p.keyboard.press("Escape");
  assert.equal(await focused(p), "Open chat");
});

await scenario("screen reader text and target sizes", DESKTOP, async (p) => {
  await open(p);
  await p.evaluate(() => {
    const live = document.querySelector("[data-bizchat]").shadowRoot.querySelector("[aria-live]");
    window.said = [];
    new MutationObserver(() => live.textContent && window.said.push(live.textContent)).observe(live, { childList: true, characterData: true, subtree: true });
  });
  await ask(p, "How long does delivery take?");
  await answered(p);
  await p.waitForTimeout(200);
  const said = await p.evaluate(() => window.said);
  assert.equal(said.length, 1, "one announcement for the whole answer");
  assert.match(said[0], /^Meera Home Studio: Delivery takes 2 to 4 working days/);
  const issues = await p.evaluate(() => {
    const root = document.querySelector("[data-bizchat]").shadowRoot;
    const out = [];
    for (const el of root.querySelectorAll("button, a, input, textarea")) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const name = el.getAttribute("aria-label") || el.textContent.trim();
      if (!name) out.push(`no name: ${el.outerHTML.slice(0, 80)}`);
      if ((r.width < 24 || r.height < 24) && !el.closest(".bubble p, .bubble li")) out.push(`small: ${name} ${r.width}x${r.height}`);
    }
    return out;
  });
  assert.deepEqual(issues, []);
});

await scenario("handoff, agent replies, unread badge", DESKTOP, async (p, shot) => {
  await open(p);
  await p.getByText("Talk to a person").click();
  await p.locator(".title").getByText("Waiting for a person to join").waitFor();
  await shot("desktop-waiting");
  await p.locator(".title").getByText("You are chatting with Priya").waitFor();
  await p.waitForTimeout(100);
  await shot("desktop-human");
  await p.locator(".head .icon").last().click();
  const polls = (await calls("GET /widget/messages")).length;
  await p.waitForTimeout(3500);
  assert.ok((await calls("GET /widget/messages")).length - polls <= 1, "slow polling while closed");
  await launcher(p).click();
  await ask(p, "Thanks, one more question");
  await p.waitForTimeout(300);
  await p.locator(".head .icon").last().click();
  await p.locator(".badge:visible").waitFor({ timeout: 20_000 });
  assert.match(await launcher(p).getAttribute("aria-label"), /1 unread/);
  await shot("desktop-unread");
  await launcher(p).click();
  assert.equal(await p.locator(".badge:visible").count(), 0);
});

await scenario("dropped stream is recovered without sending twice", DESKTOP, async (p) => {
  await open(p);
  const before = (await calls("POST /widget/chat")).length;
  await ask(p, "drop the connection");
  await p.getByText("Reconnecting").waitFor();
  await answered(p);
  assert.equal(await p.locator(".msg.visitor").count(), 1);
  assert.equal((await calls("POST /widget/chat")).length, before + 1);
  await ask(p, "drop and lost");
  await p.waitForFunction(() => document.querySelector("[data-bizchat]").shadowRoot.querySelectorAll(".rate").length === 2, null, { timeout: 20_000 });
  const [a, b] = (await calls("POST /widget/chat")).slice(-2);
  assert.equal(a.body.client_id, b.body.client_id);
});

await scenario("error, retry, stop, rate limit, expired session", DESKTOP, async (p, shot) => {
  await open(p);
  await ask(p, "fail please");
  await p.getByText("Try again", { exact: true }).waitFor();
  await shot("desktop-error");
  await p.getByText("Try again", { exact: true }).click();
  await answered(p);
  assert.equal(await p.locator(".error").count(), 0);
  await ask(p, "slow answer");
  await p.locator(".msg.bot").last().getByText("Delivery").waitFor();
  await shot("desktop-streaming");
  await p.getByLabel("Stop answering").click();
  await p.getByText("Stopped").waitFor();
  await ask(p, "rate");
  await p.getByText("That was a lot of messages").waitFor();
  await fetch(`${API}/dev/expire`, { method: "POST" });
  await p.getByText("Try again", { exact: true }).click();
  await p.locator(".rate").nth(1).waitFor();
});

await scenario("offline", DESKTOP, async (p, shot, context) => {
  await open(p);
  await context.setOffline(true);
  await p.locator(".bar").waitFor();
  await ask(p, "Hello?");
  await p.locator(".error").waitFor();
  await shot("desktop-offline");
  await context.setOffline(false);
  await p.locator(".bar").waitFor({ state: "hidden" });
  await p.getByText("Try again", { exact: true }).click();
  await answered(p);
});

await scenario("reload in the middle of an answer", DESKTOP, async (p) => {
  await open(p);
  await ask(p, "slow and long");
  await p.locator(".msg.bot").last().getByText("Delivery").waitFor();
  await p.reload();
  await p.locator(".rate").waitFor({ timeout: 25_000 });
  assert.equal(await p.locator(".msg.visitor").count(), 1);
});

await scenario("hostile answer text", DESKTOP, async (p) => {
  await open(p);
  await ask(p, "attack");
  await answered(p);
  assert.equal(await p.evaluate(() => window.hacked), undefined);
  assert.equal(await bot(p).last().locator("img, script, a").count(), 0);
});

await scenario("limit form, ticket action", DESKTOP, async (p, shot) => {
  await open(p);
  await ask(p, "limit");
  await p.locator("form.card").waitFor();
  await p.waitForTimeout(150);
  await shot("desktop-limit-form");
  const title = await p.locator("form.card h3").boundingBox();
  const area = await p.locator(".log").boundingBox();
  assert.ok(title.y >= area.y && title.y < area.y + area.height, "form title is visible");
  await p.locator("form.card").getByLabel("Dismiss").click();
  await ask(p, "ticket please");
  await p.getByText("Request created: T-1042").waitFor();
});

await scenario("snippet twice, page moves, no layout shift", DESKTOP, async (p) => {
  await p.addInitScript(() => {
    window.shift = 0;
    window.long = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.shift += e.value))).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => (window.long += l.getEntries().length)).observe({ type: "longtask", buffered: true });
  });
  await p.goto(`${PAGE}/plain.html?twice`);
  await launcher(p).waitFor();
  await p.waitForTimeout(500);
  assert.equal(await p.locator("[data-bizchat]").count(), 1);
  assert.equal(await p.evaluate(() => window.shift), 0);
  assert.equal(await p.evaluate(() => window.long), 0);
});

await scenario("strict content policy, script in head, legacy attribute", DESKTOP, async (p, shot) => {
  await p.goto(`${PAGE}/csp.html`);
  await launcher(p).click();
  await ask(p, "Delivery?");
  await answered(p);
  await shot("desktop-csp");
});

await scenario("setup mistakes stay invisible", DESKTOP, async (p) => {
  for (const id of ["missing", "forbidden"]) {
    const warned = p.waitForEvent("console", (m) => m.text().includes("[chat widget]"));
    await p.goto(`${PAGE}/plain.html?bot=${id}`);
    await warned;
    assert.equal(await p.locator("[data-bizchat]").count(), 0);
  }
});

await scenario("React: strict mode, navigation, body replaced, unmount and mount", DESKTOP, async (p) => {
  await p.goto(`${PAGE}/react.html`);
  await launcher(p).click();
  await ask(p, "Delivery?");
  await answered(p);
  await p.getByText("Navigate").click();
  assert.equal(await p.locator(".rate").count(), 1);
  await p.getByText("Remove chat").click();
  assert.equal(await p.locator("[data-bizchat]").count(), 0);
  await p.getByText("Add chat").click();
  await p.locator(".rate").waitFor();
  assert.equal(await p.locator("[data-bizchat]").count(), 1);
  await p.getByText("Replace body").click();
  await p.locator(".rate").waitFor();
  assert.equal(await p.locator("[data-bizchat]").count(), 1);
});

await scenario("BizChat API and events", DESKTOP, async (p) => {
  // A page may leave its listener before the script arrives.
  await p.addInitScript(() => {
    window.events = [];
    window.BizChat = { onEvent: (name) => window.events.push(name) };
  });
  await p.goto(`${PAGE}/plain.html`);
  await p.waitForFunction(() => window.BizChat.open);
  await p.evaluate(() => BizChat.open());
  await p.locator(".open .panel").waitFor();
  await p.evaluate(() => (BizChat.toggle(), BizChat.toggle(), BizChat.close(), BizChat.destroy(), BizChat.open()));
  assert.equal(await p.locator("[data-bizchat]").count(), 0);
  const events = await p.evaluate(() => window.events);
  for (const name of ["ready", "open", "close"]) assert.ok(events.includes(name), name);
});

await scenario("dashboard preview without network", DESKTOP, async (p, shot) => {
  const requests = [];
  p.on("request", (r) => r.url().includes(":4101") && requests.push(r.url()));
  await p.goto(`${PAGE}/preview.html`);
  await p.locator(".open .panel").waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.tagName), "BODY", "focus is not taken");
  await shot("preview");
  await p.locator(".suggest button").click();
  await p.locator(".bubble").getByText("This is a preview").waitFor();
  await p.locator("#change").click();
  await p.getByRole("heading", { name: "New name" }).waitFor();
  await shot("preview-changed");
  await launcher(p).click();
  await p.locator(".greeting").waitFor();
  await shot("preview-closed");
  assert.deepEqual(requests, []);
  assert.equal(await p.evaluate(() => localStorage.length + sessionStorage.length), 0);
});

await browser.close();
console.log(failed ? `${failed} failed` : "All passed");
process.exit(failed ? 1 : 0);
