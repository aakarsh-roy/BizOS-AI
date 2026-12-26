/** A reply that is on its way, or that did not get through. */
export interface Outgoing {
  key: number;
  text: string;
  error: string | null;
}

const NONE: Outgoing[] = [];
const outgoing = new Map<string, Outgoing[]>();
const queues = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let nextKey = 1;

/** Unsent text per conversation, so looking at another chat does not lose it. */
export const drafts = new Map<string, string>();

/**
 * Replies outside of the open chat: people answer several visitors at once, and a
 * reply that fails after they moved on must still be there when they come back.
 */
export const replies = {
  get: (conversationId: string): Outgoing[] => outgoing.get(conversationId) ?? NONE,
  sending: (conversationId: string) => replies.get(conversationId).some(({ error }) => !error),
  add(conversationId: string, text: string): Outgoing {
    const item = { key: nextKey++, text, error: null };
    set(conversationId, [...replies.get(conversationId), item]);
    return item;
  },
  setError: (conversationId: string, key: number, error: string | null) =>
    set(conversationId, replies.get(conversationId).map((item) => (item.key === key ? { ...item, error } : item))),
  remove: (conversationId: string, key: number) =>
    set(conversationId, replies.get(conversationId).filter((item) => item.key !== key)),
  /** One after the other, so replies keep their order. `run` must not throw. */
  enqueue(conversationId: string, run: () => Promise<void>) {
    queues.set(conversationId, (queues.get(conversationId) ?? Promise.resolve()).then(run));
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

function set(conversationId: string, items: Outgoing[]) {
  if (items.length > 0) outgoing.set(conversationId, items);
  else outgoing.delete(conversationId);
  listeners.forEach((listener) => listener());
}

/** On logout: the next person on this computer must not see what was typed here. */
export function forgetReplies() {
  drafts.clear();
  outgoing.clear();
  listeners.forEach((listener) => listener());
}
