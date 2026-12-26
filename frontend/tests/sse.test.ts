import { describe, expect, it, vi } from "vitest";
import { readEvents } from "@/lib/sse";

function streamOf(chunks: Uint8Array[], onCancel = () => {}) {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(chunks[index++]);
      else controller.close();
    },
    cancel: onCancel,
  });
}

const bytes = (text: string) => new TextEncoder().encode(text);

async function collect(chunks: Uint8Array[]) {
  const events: unknown[] = [];
  for await (const event of readEvents(streamOf(chunks))) events.push(event);
  return events;
}

describe("readEvents", () => {
  it("reads events and ignores keep-alives", async () => {
    expect(await collect([bytes(': ping\n\ndata: {"type":"start"}\n\n: ping\n\ndata: {"type":"done"}\n\n')])).toEqual([
      { type: "start" },
      { type: "done" },
    ]);
  });

  it("joins events cut anywhere, even inside a character", async () => {
    const all = bytes('data: {"type":"delta","text":"₹1,499 नमस्ते"}\r\n\r\n');
    const single = Array.from(all, (byte) => new Uint8Array([byte]));
    expect(await collect(single)).toEqual([{ type: "delta", text: "₹1,499 नमस्ते" }]);
  });

  it("delivers a last event without a closing blank line", async () => {
    expect(await collect([bytes('data: {"type":"done"}')])).toEqual([{ type: "done" }]);
  });

  it("closes the connection when the reader stops early", async () => {
    const onCancel = vi.fn();
    const chunks = [bytes('data: {"n":1}\n\n'), bytes('data: {"n":2}\n\n'), bytes('data: {"n":3}\n\n')];
    for await (const event of readEvents<{ n: number }>(streamOf(chunks, onCancel))) {
      if (event.n === 1) break;
    }
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
