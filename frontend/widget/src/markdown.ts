import { external, h } from "./dom";

export interface MarkdownOptions {
  /** Returns the element for a citation mark, or null to keep the plain text. */
  citation?: (n: number) => Node | null;
  /** Hide half-written markup at the end of the text. */
  streaming?: boolean;
  newTab?: string;
  /** Accessible name for code and tables, which can scroll sideways. */
  scrollable?: string;
}

const MAX_LENGTH = 24_000;
const MAX_DEPTH = 6;

/** http, https, mailto and tel only. Everything else, relative links included, is refused. */
export function safeUrl(raw: string): string | null {
  // Browsers ignore these characters inside a scheme, so refuse rather than strip.
  if (/[\u0000-\u0020\u007f-\u00a0\u2028\u2029]/.test(raw)) return null;
  if (!/^(https?:\/\/|mailto:|tel:)/i.test(raw)) return null;
  try {
    const url = new URL(raw);
    return /^(https?|mailto|tel):$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

// Bounded repeats keep the worst case linear on hostile text.
const INLINE = new RegExp(
  [
    /(`{1,3})([^`]{1,2000})\1/, // 1,2 code
    /!?\[([^[\]\n]{1,300})\]\(\s?<?([^()\s<>]{1,2000}(?:\([^()\s<>]{0,200}\)[^()\s<>]{0,500})?)>?(?:\s+"[^"\n]{0,300}")?\s?\)/, // 3,4 link
    /\[(\d{1,3}(?:\s?,\s?\d{1,3}){0,9})\](?!\()/, // 5 citation
    /\*\*(?=\S)([\s\S]{0,2000}?\S)\*\*(?!\*)/, // 6 bold
    /__(?=\S)([\s\S]{0,2000}?\S)__(?![\p{L}\p{N}_])/u, // 7 bold
    /\*(?=[^\s*])([\s\S]{0,1000}?[^\s*])\*(?!\*)/, // 8 italic
    /_(?=[^\s_])([\s\S]{0,1000}?[^\s_])_(?![\p{L}\p{N}_])/u, // 9 italic
    /(https?:\/\/[^\s<>"'`|]{1,2000})/, // 10 bare link
    /<br\s?\/?>/, // line break, common in table cells
    /\\([\\`*_{}[\]()#+\-.!|~>])/, // 11 escape
  ]
    .map((r) => r.source)
    .join("|"),
  "giu",
);

export function renderInline(text: string, parent: Node, o: MarkdownOptions, depth = 0) {
  const add = (node: Node | string) => parent.appendChild(typeof node === "string" ? document.createTextNode(node) : node);
  const wrap = (tag: "strong" | "em", inner: string) => {
    const el = h(tag);
    renderInline(inner, el, o, depth + 1);
    add(el);
  };
  if (depth > MAX_DEPTH) return void add(text);

  let from = 0;
  const pattern = new RegExp(INLINE.source, INLINE.flags);
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const at = m.index;
    // An underscore inside a word (snake_case) is not markup.
    // Checked here because older Safari has no lookbehind.
    if (at > 0 && text[at] === "_" && /[\p{L}\p{N}_]/u.test(text[at - 1])) {
      pattern.lastIndex = at + 1;
      continue;
    }
    if (at > from) add(text.slice(from, at));
    from = at + m[0].length;
    if (m[2] !== undefined) add(h("code", {}, m[2].trim() || m[2]));
    else if (m[3] !== undefined) {
      const url = safeUrl(m[4]);
      const label = document.createDocumentFragment();
      renderInline(m[3], label, { ...o, citation: undefined }, depth + 1);
      add(url ? link(url, label, o) : label);
    } else if (m[5] !== undefined) {
      const marks = m[5].split(",").map((n) => o.citation?.(Number(n)) ?? null);
      if (marks.some((x) => !x)) add(m[0]);
      else marks.forEach((x) => add(x!));
    } else if (m[6] ?? m[7]) wrap("strong", m[6] ?? m[7]);
    else if (m[8] ?? m[9]) wrap("em", m[8] ?? m[9]);
    else if (m[10]) {
      // Punctuation after an address belongs to the sentence.
      let raw = m[10].replace(/[.,;:!?*_~]+$/, "");
      while (/[)\]]$/.test(raw) && count(raw, /[)\]]/g) > count(raw, /[([]/g)) raw = raw.slice(0, -1).replace(/[.,;:!?*_~]+$/, "");
      const url = safeUrl(raw);
      add(url ? link(url, raw, o) : raw);
      if (raw.length < m[10].length) add(m[10].slice(raw.length));
    } else if (m[11]) add(m[11]);
    else add(h("br"));
  }
  if (from < text.length) add(text.slice(from));
}

const count = (s: string, r: RegExp) => (s.match(r) ?? []).length;

const link = (url: string, label: Node | string, o: MarkdownOptions) =>
  external({ href: url, rel: "noopener nofollow ugc" }, /^http/i.test(url) ? o.newTab : "", label);

const FENCE = /^ {0,3}(```|~~~)/;
const HEADING = /^ {0,3}#{1,6}\s+(.*?)\s*#*$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+•]|\d{1,4}[.)])\s+(.*)$/;
const QUOTE = /^ {0,3}>\s?/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const cells = (row: string) =>
  row.trim().replace(/\\\|/g, "\u0000").replace(/^\||\|$/g, "").split("|").map((c) => c.replace(/\u0000/g, "|").trim());

export function renderMarkdown(source: string, o: MarkdownOptions = {}): DocumentFragment {
  let text = source.slice(0, MAX_LENGTH).replace(/\r\n?/g, "\n");
  if (o.streaming) text = tidy(text);
  const out = document.createDocumentFragment();
  renderBlocks(text.split("\n"), out, o, 0);
  return out;
}

/** While text is still arriving, hide markup that has been opened but not finished. */
function tidy(text: string): string {
  const start = text.lastIndexOf("\n") + 1;
  let line = text.slice(start);
  line = line.replace(/!?\[[^\]\n]*$/, "").replace(/!?\[[^\]\n]*\]\([^)\n]*$/, "");
  line = line.replace(/(^|[^*])\*{1,2}$/, "$1");
  if (count(line, /\*\*/g) % 2) line += "**";
  return text.slice(0, start) + line;
}

function renderBlocks(lines: string[], out: Node, o: MarkdownOptions, depth: number) {
  let i = 0;
  const paragraph: string[] = [];
  const flush = () => {
    if (!paragraph.length) return;
    const p = h("p");
    // Models use single line breaks on purpose, so keep them.
    paragraph.forEach((line, n) => {
      if (n) p.append(h("br"));
      renderInline(line.trim(), p, o);
    });
    out.appendChild(p);
    paragraph.length = 0;
  };

  while (i < lines.length) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
      i++;
      out.appendChild(h("pre", { tabindex: 0, role: "region", "aria-label": o.scrollable }, h("code", {}, body.join("\n"))));
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      const strong = h("strong");
      renderInline(heading[1].replace(/\*\*/g, ""), strong, o);
      out.appendChild(h("p", { class: "h" }, strong));
      i++;
      continue;
    }
    if (RULE.test(line)) {
      flush();
      out.appendChild(h("hr"));
      i++;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && lines[i + 1].includes("|") && TABLE_RULE.test(lines[i + 1])) {
      flush();
      i = renderTable(lines, i, out, o);
      continue;
    }
    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(lines[i].replace(QUOTE, ""));
      const quote = h("blockquote");
      renderBlocks(body, quote, o, depth + 1);
      out.appendChild(quote);
      continue;
    }
    if (ITEM.test(line) && depth < MAX_DEPTH) {
      flush();
      i = renderList(lines, i, out, o, depth);
      continue;
    }
    paragraph.push(line);
    i++;
  }
  flush();
}

function renderList(lines: string[], i: number, out: Node, o: MarkdownOptions, depth: number): number {
  const first = ITEM.exec(lines[i])!;
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const list = h(ordered ? "ol" : "ul", ordered && parseInt(first[2]) !== 1 ? { start: parseInt(first[2]) } : {});
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (!m || m[1].length > indent + 1 || m[1].length < indent || /\d/.test(m[2]) !== ordered || RULE.test(lines[i])) break;
    const item = h("li");
    renderInline(m[3], item, o);
    i++;
    // Indented lines belong to this item: nested lists or more text.
    const body: string[] = [];
    while (i < lines.length) {
      const blank = !lines[i].trim();
      const next = blank ? lines[i + 1] : lines[i];
      if (next === undefined || !next.trim() || /^\s*/.exec(next)![0].length < indent + 2) break;
      body.push(lines[i++]);
    }
    if (body.length) renderBlocks(dedent(body), item, o, depth + 1);
    list.append(item);
    if (i + 1 < lines.length && !lines[i].trim() && ITEM.exec(lines[i + 1])?.[1].length === indent) i++;
  }
  out.appendChild(list);
  return i;
}

function dedent(lines: string[]): string[] {
  const by = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
  return lines.map((l) => l.slice(by));
}

function renderTable(lines: string[], i: number, out: Node, o: MarkdownOptions): number {
  const row = (line: string, tag: "th" | "td", width: number) => {
    const tr = h("tr");
    const values = cells(line);
    for (let c = 0; c < width; c++) {
      const cell = h(tag, tag === "th" ? { scope: "col" } : {});
      renderInline(values[c] ?? "", cell, o);
      tr.append(cell);
    }
    return tr;
  };
  const width = Math.min(cells(lines[i]).length, 12);
  const body = h("tbody");
  const head = row(lines[i], "th", width);
  for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) body.append(row(lines[i], "td", width));
  out.appendChild(h("div", { class: "table", tabindex: 0, role: "region", "aria-label": o.scrollable }, h("table", {}, h("thead", {}, head), body)));
  return i;
}
