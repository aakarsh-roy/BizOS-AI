import type { StreamEvent } from "./types";

/**
 * Incremental server-sent events parser. Feed it text in any split; it returns
 * the events completed by that piece. Broken JSON is skipped, never thrown.
 */
export class SseParser {
  private _buffer = "";

  push(chunk: string): StreamEvent[] {
    this._buffer += chunk;
    const blocks = this._buffer.split(/\r\n\r\n|\n\n|\r\r/);
    this._buffer = blocks.pop()!;
    return blocks.flatMap((block) => {
      const data = block.split(/\r\n|\n|\r/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5));
      try {
        const event = JSON.parse(data.join("\n"));
        return typeof event?.type === "string" ? [event] : [];
      } catch {
        // Keep-alives and damaged events. A missing "done" triggers recovery.
        return [];
      }
    });
  }

  /** Call at the end of the stream: a last event may lack its blank line. */
  flush(): StreamEvent[] {
    return this.push("\n\n");
  }
}
