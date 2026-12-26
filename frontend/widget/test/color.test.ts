import assert from "node:assert/strict";
import { test } from "node:test";
import { contrast, normalizeHex, palette, SUBTLE, SURFACE, textOn } from "../src/color";

test("contrast matches the WCAG reference values", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(contrast("#777777", "#ffffff").toFixed(2), "4.48");
  assert.equal(contrast("#123456", "#123456"), 1);
});

test("colours are cleaned", () => {
  assert.equal(normalizeHex("#ABC"), "#aabbcc");
  assert.equal(normalizeHex(" #1F5FBF "), "#1f5fbf");
  for (const bad of ["red", "", null, "#12", "url(x)", "#12345g"]) assert.match(normalizeHex(bad), /^#[0-9a-f]{6}$/);
});

test("text on any owner colour is readable, in both themes", () => {
  const steps = ["00", "33", "66", "99", "cc", "ff"];
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const c = `#${r}${g}${b}`;
    assert.ok(contrast(textOn(c), c) >= 4.5, c);
    for (const dark of [false, true]) {
      const p = palette(c, dark);
      const mode = dark ? "dark" : "light";
      assert.ok(contrast(p.onAccent, p.accentHover) >= 4.5, `hover ${c}`);
      assert.ok(contrast(p.accentText, SURFACE[mode]) >= 4.5 && contrast(p.accentText, SUBTLE[mode]) >= 4.5, `text ${c} ${mode}`);
    }
  }
});

test("neutral text and controls in the stylesheet meet AA", async () => {
  const css = (await import("widget-styles")).default;
  const block = (name: string) => css.slice(css.indexOf(name), css.indexOf("}", css.indexOf(name)));
  for (const name of [".root{", ".dark{"]) {
    const v = (k: string) => normalizeHex(new RegExp(`--${k}:\\s*(#[0-9a-f]+)`).exec(block(name))![1]);
    for (const text of ["text", "muted", "danger"]) for (const bg of ["surface", "subtle"]) assert.ok(contrast(v(text), v(bg)) >= 4.5, `${name} ${text} on ${bg}`);
    assert.ok(contrast(v("control"), v("surface")) >= 3, `${name} control`);
  }
});
