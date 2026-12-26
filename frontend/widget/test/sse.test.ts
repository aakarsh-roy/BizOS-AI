import assert from "node:assert/strict";
import { test } from "node:test";
import { SseParser } from "../src/sse";

const events = [
  { type: "start", conversation_id: "c1", visitor_message_id: "v1" },
  { type: "delta", text: "नमस्ते, line\nbreak and data: inside" },
  { type: "done", message_id: "m1", status: "bot", answered: true },
];
const wire = (nl: string) =>
  `: hello${nl}${nl}` + events.map((e, i) => `${i === 1 ? `: keep-alive${nl}` : ""}data: ${JSON.stringify(e)}${nl}${nl}`).join("");

test("every way of splitting the stream in two gives the same events", () => {
  for (const nl of ["\n", "\r\n"]) {
    const text = wire(nl);
    for (let i = 0; i <= text.length; i++) {
      const p = new SseParser();
      assert.deepEqual([...p.push(text.slice(0, i)), ...p.push(text.slice(i)), ...p.flush()], events);
    }
  }
});

test("one character at a time", () => {
  const p = new SseParser();
  assert.deepEqual([...wire("\r\n")].flatMap((c) => p.push(c)), events);
});

test("multi-byte characters split between network chunks", () => {
  const bytes = new TextEncoder().encode(wire("\n"));
  const p = new SseParser();
  const d = new TextDecoder();
  const got = [];
  for (const b of bytes) got.push(...p.push(d.decode(new Uint8Array([b]), { stream: true })));
  assert.deepEqual(got, events);
});

test("broken events are skipped, the rest arrive", () => {
  const p = new SseParser();
  assert.deepEqual(p.push('data: {oops\n\ndata: null\n\ndata: 5\n\ndata: {"no":"type"}\n\ndata: {"type":"delta","text":"ok"}\n\n'), [{ type: "delta", text: "ok" }]);
});

test("data over several lines, and a last event without a blank line", () => {
  const p = new SseParser();
  assert.deepEqual(p.push('data: {"type":"delta",\ndata: "text":"a"}'), []);
  assert.deepEqual(p.flush(), [{ type: "delta", text: "a" }]);
  assert.deepEqual(p.flush(), []);
});
