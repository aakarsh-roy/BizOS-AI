import "./dom";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Api, ApiError, type ChatRequest, type Transport } from "../src/api";
import { Chat } from "../src/chat";
import { en } from "../src/i18n";
import { SafeStore } from "../src/storage";
import type { ServerMessage, SessionResponse, StreamEvent } from "../src/types";

const server = (id: string, role: ServerMessage["role"], text: string): ServerMessage => ({
  id, role, text, author: role === "agent" ? "Priya" : null, sources: [], actions: [], feedback: null, answered: null, created_at: "2026-01-01T00:00:00Z",
});
const start: StreamEvent = { type: "start", conversation_id: "c1", visitor_message_id: "v1" };
const done: StreamEvent = { type: "done", message_id: "b1", status: "bot", answered: true };
const delta = (text: string): StreamEvent => ({ type: "delta", text });

type Turn = (on: (e: StreamEvent) => void, signal: AbortSignal) => void | Promise<void>;

const started: Chat[] = [];
afterEach(() => started.splice(0).forEach((chat) => chat.dispose()));

function setup(turns: Turn[], messages: Transport["messages"] = async () => ({ messages: [], status: "bot" })) {
  const sent: ChatRequest[] = [];
  const log: string[] = [];
  const forms: string[] = [];
  const incoming: string[] = [];
  const api: Transport = {
    async chat(body, on, signal) {
      sent.push(body());
      log.push("chat");
      await turns.shift()!(on, signal);
    },
    messages: (c, after) => (log.push(`messages:${after}`), messages(c, after)),
    feedback: async () => {},
    handoff: async () => (log.push("handoff"), { conversation_id: "c1", status: "waiting", message: "We asked the team" }),
    contact: async () => ({ reference: "T-1" }),
    reset: async () => {},
    deleteMe: async () => {},
    remember() {},
    forget() {},
  };
  const tab = new SafeStore();
  const chat = new Chat(api, {
    list() {}, message() {}, state() {}, event() {}, watching: () => true,
    form: (r) => forms.push(r), incoming: (m) => incoming.push(m.text),
  }, en, tab, async () => {});
  started.push(chat);
  return { chat, sent, log, forms, incoming, tab, texts: () => chat.messages.map((m) => `${m.role}:${m.text}`) };
}

test("a normal answer", async () => {
  const x = setup([(on) => [start, delta("Hel"), delta("lo"), done].forEach(on)]);
  await x.chat.send(" Hi ");
  assert.deepEqual(x.texts(), ["visitor:Hi", "bot:Hello"]);
  assert.equal(x.chat.messages[1].id, "b1");
  assert.deepEqual(x.incoming, ["Hello"]);
  assert.equal(x.chat.busy, false);
  assert.equal(x.tab.get("pending"), null);
});

test("dropped stream: the finished answer is fetched, nothing is sent twice", async () => {
  const x = setup(
    [(on) => { on(start); on(delta("Hal")); throw new TypeError("network"); }],
    async () => ({ messages: [server("b1", "bot", "Half and the rest")], status: "bot" }),
  );
  await x.chat.send("Hi");
  assert.deepEqual(x.texts(), ["visitor:Hi", "bot:Half and the rest"]);
  assert.deepEqual(x.log, ["chat", "messages:v1"]);
});

test("a stream that ends without done counts as dropped", async () => {
  const x = setup(
    [(on) => { on(start); on(delta("Hal")); }],
    async () => ({ messages: [server("b1", "bot", "Half")], status: "bot" }),
  );
  await x.chat.send("Hi");
  assert.deepEqual(x.texts(), ["visitor:Hi", "bot:Half"]);
});

test("dropped stream without an answer: resent once with the same client_id", async () => {
  const x = setup([
    (on) => { on(start); on(delta("Hal")); throw new TypeError("network"); },
    (on) => [start, delta("Whole"), done].forEach(on),
  ]);
  await x.chat.send("Hi");
  assert.deepEqual(x.texts(), ["visitor:Hi", "bot:Whole"]);
  assert.equal(x.sent.length, 2);
  assert.equal(x.sent[0].client_id, x.sent[1].client_id);
  assert.equal(x.sent[1].conversation_id, "c1");
});

test("no connection at all: error with Retry, which reuses the client_id and checks first", async () => {
  const down = () => { throw new TypeError("network"); };
  let answers: ServerMessage[] = [];
  const x = setup([(on) => [start, delta("One"), done].forEach(on), down, down, (on) => [{ ...start, visitor_message_id: "v2" } as StreamEvent, delta("Two"), { ...done, message_id: "b2" } as StreamEvent].forEach(on)],
    async () => ({ messages: answers, status: "bot" }));
  await x.chat.send("first");
  await x.chat.send("second");
  const failed = x.chat.messages[2];
  assert.equal(failed.error, en.failed);
  assert.equal(failed.canRetry, true);
  assert.deepEqual(x.texts(), ["visitor:first", "bot:One", "visitor:second"]);
  answers = [];
  await x.chat.retry(failed);
  assert.equal(failed.error, undefined);
  assert.deepEqual(x.texts(), ["visitor:first", "bot:One", "visitor:second", "bot:Two"]);
  assert.equal(new Set(x.sent.slice(1).map((s) => s.client_id)).size, 1);
});

test("Retry finds an answer that arrived meanwhile", async () => {
  const x = setup(
    [(on) => { on(start); on({ type: "error", code: "upstream", message: "The assistant had a problem.", retryable: true }); }],
    async () => ({ messages: [server("b1", "bot", "Late answer")], status: "bot" }),
  );
  await x.chat.send("Hi");
  assert.equal(x.chat.messages[0].error, "The assistant had a problem.");
  await x.chat.retry(x.chat.messages[0]);
  assert.deepEqual(x.texts(), ["visitor:Hi", "bot:Late answer"]);
  assert.equal(x.sent.length, 1);
});

test("429 is friendly, a refused message has no Retry, 402 opens the form", async () => {
  const fail = (status: number, message = "") => () => { throw new ApiError(status, "x", message); };
  const x = setup([fail(429), fail(422, "Message is too long."), fail(402)]);
  await x.chat.send("a");
  await x.chat.send("b");
  await x.chat.send("c");
  const [a, b, c] = x.chat.messages;
  assert.deepEqual([a.error, a.canRetry], [en.tooMany, true]);
  assert.deepEqual([b.error, b.canRetry], ["Message is too long.", false]);
  assert.equal(c.error, undefined);
  assert.deepEqual(x.forms, ["limit"]);
});

test("Stop keeps the partial text and does not resend", async () => {
  const x = setup([(on, signal) => new Promise((_, reject) => {
    on(start);
    on(delta("Part"));
    signal.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
  })]);
  const sending = x.chat.send("Hi");
  await Promise.resolve();
  x.chat.stop();
  await sending;
  assert.deepEqual(x.texts(), ["visitor:Hi", "bot:Part"]);
  assert.equal(x.chat.messages[1].state, "stopped");
  assert.equal(x.sent.length, 1);
  assert.equal(x.chat.busy, false);
});

test("with a person there is no bot reply, and missed agent messages go before the new one", async () => {
  const x = setup(
    [(on) => [start, delta("One"), done].forEach(on), (on) => [{ ...start, visitor_message_id: "v2" } as StreamEvent, { ...done, message_id: "", status: "human" } as StreamEvent].forEach(on)],
    async () => ({ messages: [server("a1", "agent", "I can help"), server("v2", "visitor", "again")], status: "human" }),
  );
  await x.chat.send("first");
  await x.chat.send("again");
  assert.deepEqual(x.texts(), ["visitor:first", "bot:One", "agent:I can help", "visitor:again"]);
  assert.equal(x.chat.agent, "Priya");
  assert.deepEqual(x.incoming, ["One", "I can help"]);
  x.chat.dispose();
});

test("syncing twice adds nothing twice", async () => {
  const x = setup([(on) => [start, { ...done, message_id: "", status: "waiting" } as StreamEvent].forEach(on)],
    async () => ({ messages: [server("a1", "agent", "Hello")], status: "human" }));
  await x.chat.send("Hi");
  await x.chat.sync();
  await x.chat.sync();
  assert.deepEqual(x.texts(), ["visitor:Hi", "agent:Hello"]);
  x.chat.dispose();
});

test("a reply lands after the note that announced it", async () => {
  const x = setup([(on) => [start, delta("Sure"), done].forEach(on)],
    async () => ({ messages: [server("a1", "agent", "Hello")], status: "human" }));
  await x.chat.send("Hi");
  await x.chat.handoff(false);
  await x.chat.sync();
  assert.deepEqual(x.texts().slice(1), ["bot:Sure", "system:We asked the team", "agent:Hello"]);
  x.chat.dispose();
});

test("handoff before the first message lets the server start the conversation", async () => {
  const x = setup([(on) => [start, delta("Sure"), done].forEach(on)]);
  await x.chat.handoff(false);
  assert.equal(x.log[0], "handoff");
  assert.equal(x.sent.length, 0);
  assert.equal(x.chat.conversationId, "c1");
  assert.equal(x.chat.status, "waiting");
  x.chat.dispose();
});

test("an unfinished message from the previous page is picked up", async () => {
  const x = setup([], async () => ({ messages: [server("b1", "bot", "Answer")], status: "bot" }));
  x.tab.set("pending", JSON.stringify({ clientId: "k", text: "Hi", at: Date.now() }));
  x.chat.restore({ token: "t", expires_in: 1, resume_token: "r", config: {}, conversation: { id: "c1", status: "bot", messages: [server("v1", "visitor", "Hi")] } });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(x.texts(), ["visitor:Hi", "bot:Answer"]);
});

// ---- Api: sessions and tokens ----

function fakeFetch(reply: (path: string, init: RequestInit, n: number) => [number, unknown]) {
  const calls: { path: string; auth: string | null; body: Record<string, unknown> | null }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const path = String(url).replace("https://app.example/api", "");
    calls.push({ path, auth: (init.headers as Record<string, string>).Authorization ?? null, body: init.body ? JSON.parse(String(init.body)) : null });
    assert.equal(init.credentials, "omit");
    const [status, data] = reply(path, init, calls.length);
    return new Response(JSON.stringify(data), { status });
  }) as typeof fetch;
  return calls;
}
const session = (n: number): SessionResponse => ({ token: `t${n}`, expires_in: 60, resume_token: `r${n}`, config: {}, conversation: null });

test("401 renews the session once with the resume token, then repeats the call", async () => {
  let sessions = 0;
  const calls = fakeFetch((path, init) => {
    if (path === "/widget/session") return [200, session(++sessions)];
    const auth = (init.headers as Record<string, string>).Authorization;
    return auth === "Bearer t2" ? [200, { ok: true }] : [401, { error: { code: "session_expired", message: "" } }];
  });
  const api = new Api("https://app.example/api", "bot", new SafeStore());
  await api.connect();
  await Promise.all([api.feedback("m", "up"), api.feedback("m", "down")]);
  assert.equal(sessions, 2);
  assert.equal(calls.filter((c) => c.path === "/widget/session")[1].body!.resume_token, "r1");
  assert.equal(calls[0].body!.page_url, "https://shop.example/page");
});

test("a second 401 is an error, not a loop", async () => {
  const calls = fakeFetch((path) => (path === "/widget/session" ? [200, session(1)] : [401, { error: { code: "x", message: "" } }]));
  const api = new Api("https://app.example/api", "bot", new SafeStore());
  await assert.rejects(api.reset(), (e: ApiError) => e.status === 401);
  assert.equal(calls.length, 4);
});

test("the resume token is stored only after the visitor uses the chat, and removed on request", async () => {
  fakeFetch(() => [200, session(1)]);
  const store = new SafeStore();
  const api = new Api("https://app.example/api", "bot", store);
  await api.connect();
  assert.equal(store.get("resume"), null);
  api.remember();
  assert.equal(store.get("resume"), "r1");
  api.forget();
  assert.equal(store.get("resume"), null);
});

test("blocked storage falls back to memory", () => {
  const real = window.localStorage;
  Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("", "SecurityError"); } });
  const store = new SafeStore("localStorage", "x:");
  store.set("a", "1");
  assert.equal(store.get("a"), "1");
  Object.defineProperty(window, "localStorage", { configurable: true, value: real });
});
