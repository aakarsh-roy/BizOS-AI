// Development server for the widget. Two ports, so every API call is cross-origin:
//   4100  pages and /widget.js        4101  a contract-shaped API with CORS
// Words in a message choose the behaviour; see README.md. State lives in memory.
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const PAGES = Number(process.env.PAGES_PORT ?? 4100);
const API = Number(process.env.API_PORT ?? 4101);
const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "../../public");

const LOGO = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEAQH/xm2ZtwAAAABJRU5ErkJggg==`;
const BASE = {
  name: "Meera Home Studio",
  welcome_message: "Hello! I can help with **orders, delivery and returns**. What would you like to know?",
  appearance: { color: "#0f6b5c", position: "right", theme: "light", logo_url: null },
  suggested_questions: ["How long does delivery take?", "What is your return policy?", "Do you make custom sizes?"],
  greeting: { enabled: true, delay_seconds: 1, text: "Looking for something? Ask me about sizes, delivery or returns." },
  consent: { enabled: false, text: "", privacy_url: null },
  actions: { leads: true, tickets: true, handoff: true },
  booking_url: "https://example.com/book",
  whatsapp_number: "+91 98765 43210",
  powered_by: { text: "Powered by Example", url: "https://example.com" },
  away: { active: false, message: "" },
  handoff: true,
};
/** Bot ids and what differs from the base. "a+b" combines them. */
const VARIANTS = {
  demo: {},
  dark: { appearance: { theme: "dark" } },
  auto: { appearance: { theme: "auto" } },
  left: { appearance: { position: "left" } },
  yellow: { appearance: { color: "#ffd60a" } },
  black: { appearance: { color: "#111111" } },
  white: { appearance: { color: "#ffffff" } },
  logo: { appearance: { logo_url: LOGO } },
  brokenlogo: { appearance: { logo_url: "/missing.png" } },
  consent: { consent: { enabled: true, text: "Messages are stored so our team can help you. An AI assistant answers first.", privacy_url: "https://example.com/privacy" } },
  away: { away: { active: true, message: "We are open Monday to Saturday, 9 am to 6 pm. Leave your details and we will reply by email." } },
  bare: { greeting: { enabled: false }, booking_url: null, whatsapp_number: null, powered_by: null, handoff: false, suggested_questions: [], actions: { leads: false, tickets: false, handoff: false } },
};
const config = (id) =>
  id.split("+").reduce((c, part) => {
    const out = { ...c };
    for (const [k, v] of Object.entries(VARIANTS[part] ?? {})) out[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...c[k], ...v } : v;
    return out;
  }, BASE);

const sources = [
  { n: 1, title: "Delivery and shipping", url: "https://example.com/delivery", excerpt: "Orders placed before 2 pm leave our workshop the same day. Metro cities take 2 to 4 working days, other places 5 to 7.", type: "website" },
  { n: 2, title: "Returns policy 2026.pdf", url: null, excerpt: "Unused items can be returned within 14 days in the original packing. Custom sizes cannot be returned.", type: "file" },
];
const DELIVERY = `Delivery takes **2 to 4 working days** in metro cities and 5 to 7 elsewhere [1].

| Area | Time | Cost |
|---|---|---|
| Metro cities | 2 to 4 days | Free above ₹999 |
| Other places | 5 to 7 days | ₹79 |

- Orders before 2 pm leave the same day
- You get a tracking link by email

Unused items can be returned within 14 days [2]. See [delivery details](https://example.com/delivery).`;

const visitors = new Map(); // resume token -> visitor
const tokens = new Map(); // access token -> visitor
export const log = [];
let ids = 1000;
const id = (p) => `${p}${++ids}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const message = (role, text, extra = {}) => ({
  id: id("m"), role, text, author: null, sources: [], actions: [], feedback: null, answered: null, created_at: new Date().toISOString(), ...extra,
});

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}
const error = (res, status, code, text, fields = null) => send(res, status, { error: { code, message: text, fields }, request_id: "dev" });

async function chat(res, v, body) {
  const c = (v.conversation ??= { id: id("c"), status: "bot", messages: [] });
  const text = body.message;
  if (/rate/i.test(text) && !v.limited) {
    v.limited = true;
    return error(res, 429, "rate_limited", "Too many requests");
  }
  let mine = c.messages.find((m) => m.client_id === body.client_id);
  const repeat = !!mine;
  if (!mine) c.messages.push((mine = message("visitor", text, { client_id: body.client_id })));

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  const emit = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  emit({ type: "start", conversation_id: c.id, visitor_message_id: mine.id });
  const finish = (m) => {
    emit({ type: "done", message_id: m?.id ?? "", status: c.status, answered: true });
    res.end();
  };
  if (c.status !== "bot") {
    setTimeout(() => {
      c.status = "human";
      c.messages.push(message("agent", "Hi, Priya here. Let me check that for you.", { author: "Priya" }));
    }, 1500);
    return finish();
  }
  const stream = async (answer, extra = {}, stopAt = Infinity) => {
    emit({ type: "status", text: "Looking that up" });
    await sleep(500);
    const bytes = Buffer.from(answer.match(/[\s\S]{1,9}/g).map((t) => `data: ${JSON.stringify({ type: "delta", text: t })}\n\n`).join(""));
    // Odd sizes on purpose: chunks end inside events and inside characters.
    for (let i = 0, n = 0; i < bytes.length; i += 97, n++) {
      if (n >= stopAt) return res.destroy();
      res.write(bytes.subarray(i, i + 97));
      await sleep(/slow/i.test(text) ? 150 : 20);
    }
    if (extra.sources) emit({ type: "sources", items: extra.sources });
    for (const a of extra.actions ?? []) emit({ type: "action", action: a.type, reference: a.reference });
  };
  const save = (answer, extra) => {
    const m = message("bot", answer, { answered: true, ...extra });
    c.messages.push(m);
    return m;
  };
  if (/drop/i.test(text) && !repeat) {
    // The connection dies, the answer is finished on the server a moment later.
    await stream(DELIVERY, {}, 4);
    if (!/lost/i.test(text)) setTimeout(() => save(DELIVERY, { sources }), 900);
    return;
  }
  if (/fail/i.test(text) && !repeat) {
    emit({ type: "error", code: "upstream", message: "The assistant had a problem answering. Please try again.", retryable: true });
    return res.end();
  }
  if (/limit/i.test(text)) {
    emit({ type: "form", form: "contact", reason: "limit" });
    return finish();
  }
  if (/person/i.test(text)) {
    const answer = "Of course. I can bring in someone from the team.";
    await stream(answer);
    return finish(save(answer));
  }
  if (/ticket/i.test(text)) {
    const answer = "I have passed this to the team. They will reply by email.";
    const actions = [{ type: "ticket_created", reference: "T-1042" }];
    await stream(answer, { actions });
    return finish(save(answer, { actions }));
  }
  if (/attack/i.test(text)) {
    const answer = '<img src=x onerror="window.hacked=1"> [click](javascript:window.hacked=1) **<script>window.hacked=1</script>** `<b>`';
    await stream(answer);
    return finish(save(answer));
  }
  await stream(DELIVERY, { sources });
  finish(save(DELIVERY, { sources }));
}

const api = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  const route = `${req.method} ${url.pathname.replace("/api", "")}`;
  if (route === "GET /dev/log") return send(res, 200, log);
  if (route === "POST /dev/expire") {
    tokens.clear();
    return send(res, 200, {});
  }
  log.push({ route, body, query: url.search });
  if (route === "POST /widget/session") {
    if (body.bot_id === "missing") return error(res, 404, "bot_not_found", "This chatbot does not exist.");
    if (body.bot_id === "forbidden") return error(res, 403, "origin_not_allowed", "This website is not allowed to show the chatbot.");
    const resume = visitors.has(body.resume_token) ? body.resume_token : id("resume-");
    if (!visitors.has(resume)) visitors.set(resume, { resume, conversation: null });
    const v = visitors.get(resume);
    const token = id("token-");
    tokens.set(token, v);
    return send(res, 200, { token, expires_in: 3600, resume_token: resume, config: config(body.bot_id), conversation: v.conversation });
  }
  const v = tokens.get((req.headers.authorization ?? "").replace("Bearer ", ""));
  if (!v) return error(res, 401, "session_expired", "Session expired.");
  const c = v.conversation;
  switch (route) {
    case "POST /widget/chat":
      return chat(res, v, body);
    case "GET /widget/messages": {
      const at = c?.messages.findIndex((m) => m.id === url.searchParams.get("after")) ?? -1;
      return send(res, 200, { messages: c?.messages.slice(at + 1) ?? [], status: c?.status ?? "bot" });
    }
    case "POST /widget/feedback":
      c.messages.find((m) => m.id === body.message_id).feedback = body.rating;
      return send(res, 200, { ok: true });
    case "POST /widget/handoff":
      c.status = "waiting";
      setTimeout(() => {
        c.status = "human";
        c.messages.push(message("agent", "Hello, this is Priya. How can I help?", { author: "Priya" }));
      }, 3000);
      return send(res, 200, { conversation_id: c.id, status: "waiting", message: "We have let the team know. Someone will join shortly." });
    case "POST /widget/contact":
      if (/invalid/.test(body.email)) return error(res, 422, "validation", "Please check the form.", { email: "This email address does not exist." });
      return send(res, 200, { reference: "T-1043" });
    case "POST /widget/reset":
      v.conversation = null;
      return send(res, 200, { ok: true });
    case "DELETE /widget/me":
      visitors.delete(v.resume);
      for (const [t, owner] of tokens) if (owner === v) tokens.delete(t);
      return send(res, 200, { ok: true });
    default:
      return error(res, 404, "not_found", "Not found.");
  }
});

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
let reactBundle;
const pages = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://x");
  try {
    let body;
    if (pathname === "/react-app.js") {
      reactBundle ??= (await build({
        entryPoints: [path.join(here, "pages/react-app.jsx")], bundle: true, write: false, format: "iife", jsx: "automatic",
        define: { "process.env.NODE_ENV": '"development"' },
      })).outputFiles[0].text;
      body = reactBundle;
    } else if (/^\/widget(-\w+)?\.js$/.test(pathname)) body = await readFile(path.join(publicDir, pathname));
    else body = await readFile(path.join(here, "pages", path.basename(pathname === "/" ? "/plain.html" : pathname)));
    // A strict policy, to prove the widget needs no inline styles, eval or foreign hosts.
    const csp = `default-src 'none'; script-src 'self' ${pathname.startsWith("/csp") ? "" : "'unsafe-inline'"}; connect-src http://localhost:${API}; img-src 'self' data:; ${pathname.startsWith("/csp") ? "require-trusted-types-for 'script'" : "style-src 'unsafe-inline'"}`;
    res.writeHead(200, { "Content-Type": TYPES[path.extname(pathname)] ?? TYPES[".html"], "Content-Security-Policy": csp, "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
});

api.listen(API);
pages.listen(PAGES, () => console.log(`Pages: http://localhost:${PAGES}/plain.html   API: http://localhost:${API}/api`));
