/**
 * Reads a `text/event-stream` body as JSON events. Works on POST responses,
 * which EventSource cannot do. Lines starting with ":" are keep-alives.
 */
export async function* readEvents<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let data: string[] = [];

  const takeLine = (line: string): T | undefined => {
    if (line === "") {
      if (data.length === 0) return undefined;
      const payload = data.join("\n");
      data = [];
      return JSON.parse(payload) as T;
    }
    if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    return undefined;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r\n|\n/);
      // The last piece may be half a line; keep it until more arrives.
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        const event = takeLine(line);
        if (event !== undefined) yield event;
      }
      if (done) {
        const last = takeLine("");
        if (last !== undefined) yield last;
        return;
      }
    }
  } finally {
    // Runs on early exit too, so stopping an answer closes the connection.
    await reader.cancel().catch(() => undefined);
  }
}
