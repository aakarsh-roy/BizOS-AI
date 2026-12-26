import { html } from "./dom";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMarkdown, safeUrl, type MarkdownOptions } from "../src/markdown";

const md = (text: string, o?: MarkdownOptions) => html(renderMarkdown(text, o));
const box = (text: string, o?: MarkdownOptions) => {
  const el = document.createElement("div");
  el.append(renderMarkdown(text, o));
  return el;
};

test("only http, https, mailto and tel addresses are accepted", () => {
  for (const good of ["https://a.example/x?y=1", "http://a.example", "mailto:a@b.co", "tel:+911234567890"]) assert.ok(safeUrl(good), good);
  for (const bad of [
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\nscript:alert(1)", "\u0001javascript:alert(1)", " https://a.example",
    "data:text/html,<script>1</script>", "vbscript:x", "file:///etc/passwd", "//evil.example", "/relative", "blob:https://a/b", "https://",
  ]) assert.equal(safeUrl(bad), null, bad);
});

test("unsafe links keep their label and lose the address", () => {
  for (const url of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "javascript&#58;alert(1)", "//evil.example"]) {
    const el = box(`[click](${url})`);
    assert.equal(el.querySelector("a"), null, url);
    assert.match(el.textContent!, /click/);
  }
});

test("links carry safe attributes", () => {
  const a = box("[site](https://a.example/p_(1))").querySelector("a")!;
  assert.equal(a.getAttribute("href"), "https://a.example/p_(1)");
  assert.equal(a.getAttribute("rel"), "noopener nofollow ugc");
  assert.equal(a.getAttribute("target"), "_blank");
});

test("HTML in text is shown, never created", () => {
  const attack = '<img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:alert(1)">x</a><svg onload=alert(1)>';
  for (const text of [attack, `**${attack}**`, `- ${attack}`, `# ${attack}`, `\`${attack}\``, `\`\`\`\n${attack}\n\`\`\``, `| a |\n| - |\n| ${attack} |`, `> ${attack}`, `[${"<img src=x onerror=alert(1)>"}](https://a.example)`]) {
    const el = box(text);
    assert.equal(el.querySelector("img, script, svg, iframe, [onerror], [onload]"), null, text);
    for (const a of el.querySelectorAll("a")) assert.match(a.getAttribute("href")!, /^https:/);
  }
});

test("attributes cannot be broken out of", () => {
  const el = box('[x](https://a.example/"onmouseover="alert(1))');
  for (const a of el.querySelectorAll("*")) assert.equal(a.hasAttribute("onmouseover"), false);
});

test("nested markup", () => {
  assert.equal(md("**bold *and italic* `code`**"), "<p><strong>bold <em>and italic</em> <code>code</code></strong></p>");
  assert.equal(box("**[a](javascript:x) [b](https://b.example)**").querySelectorAll("strong a").length, 1);
  assert.equal(md("- one\n  - two\n    - three\n- four"), "<ul><li>one<ul><li>two<ul><li>three</li></ul></li></ul></li><li>four</li></ul>");
  assert.doesNotThrow(() => md(`${"> ".repeat(500)}deep`));
  assert.doesNotThrow(() => md(Array.from({ length: 300 }, (_, i) => `${"  ".repeat(i)}- x`).join("\n")));
});

test("blocks", () => {
  assert.equal(md("## Title\ntext\nmore"), '<p class="h"><strong>Title</strong></p><p>text<br>more</p>');
  assert.equal(md("3. a\n4. b"), '<ol start="3"><li>a</li><li>b</li></ol>');
  const table = box("| Item | Price |\n|:--|--:|\n| Tea \\| milk | **40** |").querySelector("table")!;
  assert.equal(table.querySelectorAll("th").length, 2);
  assert.equal(table.querySelector("td")!.textContent, "Tea | milk");
  assert.equal(table.querySelector("td strong")!.textContent, "40");
  assert.equal(box("```js\nlet a = '<b>';\n```").querySelector("pre")!.textContent, "let a = '<b>';");
});

test("words with underscores and stars in sums stay as they are", () => {
  assert.equal(md("snake_case_name and 2 * 3 * 4"), "<p>snake_case_name and 2 * 3 * 4</p>");
  assert.equal(md("_yes_ and __so__"), "<p><em>yes</em> and <strong>so</strong></p>");
});

test("bare links leave sentence punctuation outside", () => {
  const el = box("See (https://a.example/x). Or https://b.example/y, ok");
  assert.deepEqual([...el.querySelectorAll("a")].map((a) => a.getAttribute("href")), ["https://a.example/x", "https://b.example/y"]);
  assert.equal(el.textContent, "See (https://a.example/x). Or https://b.example/y, ok");
});

test("citation marks use the callback, unknown ones stay text", () => {
  const citation = (n: number) => {
    if (n > 2) return null;
    const b = document.createElement("button");
    b.textContent = String(n);
    return b;
  };
  assert.equal(box("Yes [1][2] and [1, 2].", { citation }).querySelectorAll("button").length, 4);
  assert.equal(md("No [9]", { citation }), "<p>No [9]</p>");
  assert.equal(box("`a[1]`", { citation }).querySelectorAll("button").length, 0);
});

test("half-written markup is hidden while streaming", () => {
  const s = (t: string) => md(t, { streaming: true });
  assert.equal(s("Open **nine to"), "<p>Open <strong>nine to</strong></p>");
  assert.equal(s("Open **"), "<p>Open</p>");
  assert.equal(s("See [our page](https://a.exam"), "<p>See</p>");
  assert.equal(s("Fine [1"), "<p>Fine</p>");
});

test("hostile input stays fast", () => {
  const started = performance.now();
  for (const piece of ["**", "*", "_", "[", "[a](", "`", "|", "\\", "__a", "- ", "~", "https://", "[1,", "!["]) md(piece.repeat(8000));
  md(`|a|\n${"|-".repeat(5000)}x`);
  assert.ok(performance.now() - started < 4000, `${performance.now() - started} ms`);
});
