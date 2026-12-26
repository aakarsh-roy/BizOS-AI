import type { Transport } from "./api";
import type { Strings } from "./i18n";

/** Stands in for the server inside the dashboard preview. Makes no requests. */
export function previewTransport(t: Strings): Transport {
  const id = () => Math.random().toString(36).slice(2);
  return {
    async chat(_, on, signal) {
      on({ type: "start", conversation_id: "preview", visitor_message_id: id() });
      await new Promise((r) => setTimeout(r, 700));
      if (signal.aborted) return;
      on({ type: "delta", text: t.previewReply });
      on({ type: "done", message_id: id(), status: "bot", answered: true });
    },
    messages: async () => ({ messages: [], status: "bot" }),
    feedback: async () => {},
    handoff: async () => ({ conversation_id: "preview", status: "waiting", message: t.waiting }),
    contact: async () => ({ reference: "T-1001" }),
    reset: async () => {},
    deleteMe: async () => {},
    remember() {},
    forget() {},
  };
}
