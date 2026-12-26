import { ApiError, type Transport } from "./api";
import type { Strings } from "./i18n";
import type { SafeStore } from "./storage";
import type { ContactDetails, ConversationStatus, FormReason, Rating, ServerMessage, SessionResponse, StreamEvent } from "./types";

export interface Message extends Omit<ServerMessage, "id" | "created_at"> {
  key: string;
  id?: string;
  clientId?: string;
  /** Only bot answers created in this page go through "pending" and "streaming". */
  state: "pending" | "streaming" | "stopped" | "done";
  statusText?: string;
  error?: string;
  canRetry?: boolean;
}

export interface ChatHooks {
  /** Messages were added or removed. */
  list(): void;
  /** One message changed. */
  message(m: Message): void;
  /** Status, busy flag or agent changed. */
  state(): void;
  form(reason: FormReason): void;
  /** Something a visitor should hear about: a finished answer or a new reply. */
  incoming(m: Message): void;
  event(name: string, data?: Record<string, unknown>): void;
  /** True while the visitor can see the conversation. */
  watching(): boolean;
}

const POLL_OPEN = 2500;
/** Slower check that only feeds the unread badge while the panel is closed. */
const POLL_CLOSED = 15_000;
const POLL_MAX = 30_000;
/** How long an unanswered message from a previous page still counts as in progress. */
const IN_PROGRESS = 120_000;

/** Array.prototype.findLast is missing in browsers from before 2022. */
const last = <T>(list: T[], test: (item: T) => unknown): T | undefined => {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) return list[i];
};

let counter = 0;
const newKey = () => `m${++counter}`;

export const newClientId = (): string => {
  // randomUUID exists only on secure pages, and shop sites may still use http.
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
};

const blank = (role: Message["role"], text = ""): Message => ({
  key: newKey(), role, text, author: null, sources: [], actions: [], feedback: null, answered: null, state: "done",
});

export class Chat {
  messages: Message[] = [];
  status: ConversationStatus = "bot";
  conversationId?: string;
  busy = false;
  agent: string | null = null;

  private _ctl: AbortController | null = null;
  private _pollTimer?: ReturnType<typeof setTimeout>;
  private _pollFailures = 0;
  private _polling = false;
  private _stopped = false;

  constructor(
    private _api: Transport,
    private _hooks: ChatHooks,
    private _t: Strings,
    private _tab: SafeStore,
    private _sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  get hasVisitorMessages() {
    return this.messages.some((m) => m.role === "visitor");
  }

  // ---- Session ----

  /** First session of this page: show the stored transcript and pick up an unfinished answer. */
  restore(session: SessionResponse) {
    const c = session.conversation;
    this.conversationId = c?.id;
    this.status = c?.status ?? "bot";
    this.messages = (c?.messages ?? []).map((m) => this._fromServer(m));
    this._findAgent();
    this._hooks.list();
    this._hooks.state();
    this._resumePending(c?.messages[c.messages.length - 1]);
    this.schedule();
  }

  /** A renewed session keeps what is on screen and only corrects the conversation. */
  renewed(session: SessionResponse) {
    this.conversationId = session.conversation?.id;
    if (session.conversation) this._setStatus(session.conversation.status);
  }

  private _resumePending(latest?: ServerMessage) {
    let pending: { clientId: string; text: string; at: number } | null = null;
    try {
      pending = JSON.parse(this._tab.get("pending") ?? "null");
    } catch {}
    this._tab.remove("pending");
    if (!pending || Date.now() - pending.at > IN_PROGRESS) return;
    const { clientId, text } = pending;
    if (latest?.role === "visitor" && latest.text.trim() === text) {
      const m = this.messages[this.messages.length - 1];
      m.clientId = clientId;
      void this._run(m, true);
    } else if (!this.messages.some((m) => m.role === "visitor" && m.text.trim() === text)) {
      const m = { ...blank("visitor", text), clientId, error: this._t.failed, canRetry: true };
      this.messages.push(m);
      this._hooks.list();
    }
  }

  // ---- Sending ----

  async send(text: string): Promise<void> {
    text = text.trim();
    if (!text || this.busy) return;
    const m: Message = { ...blank("visitor", text), clientId: newClientId() };
    this.messages.push(m);
    this._hooks.event("message_sent");
    await this._run(m, false);
  }

  async retry(m: Message): Promise<void> {
    if (this.busy || !m.clientId) return;
    // Something may have been answered while the connection was down.
    await this._run(m, true);
  }

  stop() {
    this._stopped = true;
    this._ctl?.abort();
  }

  private async _run(m: Message, checkFirst: boolean) {
    const ctl = (this._ctl = new AbortController());
    const reply: Message = { ...blank("bot"), state: "pending" };
    this._stopped = false;
    this.busy = true;
    m.error = undefined;
    this._tab.set("pending", JSON.stringify({ clientId: m.clientId, text: m.text, at: Date.now() }));
    clearTimeout(this._pollTimer);
    this.messages.splice(this.messages.indexOf(m) + 1, 0, reply);
    this._hooks.list();
    this._hooks.state();
    this._hooks.message(m);

    let finished = false;
    try {
      if (checkFirst && this.conversationId) finished = await this._recover(m, reply, ctl.signal, [0]);
      for (let attempt = 0; !finished; attempt++) {
        finished = await this._stream(m, reply, ctl.signal);
        if (finished || ctl.signal.aborted) break;
        // The connection dropped. Look for a finished answer before sending again.
        reply.state = "pending";
        reply.statusText = this._t.reconnecting;
        this._hooks.message(reply);
        finished = await this._recover(m, reply, ctl.signal, m.id ? [600, 1200, 2500, 4000] : [800]);
        if (finished || ctl.signal.aborted) break;
        if (attempt >= 1) throw new ApiError(0, "network");
      }
    } catch (e) {
      if (!ctl.signal.aborted) this._fail(m, reply, e);
    }
    if (this._ctl !== ctl) return; // The conversation was reset meanwhile.
    this._ctl = null;
    this.busy = false;
    this._tab.remove("pending");
    if (this._stopped && !finished) {
      reply.state = "stopped";
      reply.statusText = undefined;
    }
    this._hooks.message(reply);
    this._hooks.state();
    if (reply.state === "done" && reply.text && this.messages.includes(reply)) this._hooks.incoming(reply);
    this.schedule();
  }

  /** One attempt. True when the turn is complete, false when the connection dropped. */
  private async _stream(m: Message, reply: Message, signal: AbortSignal): Promise<boolean> {
    let complete = false;
    let failure: ApiError | null = null;
    const before = this.status;
    Object.assign(reply, { text: "", sources: [], actions: [], state: "pending" });

    const on = (e: StreamEvent) => {
      if (signal.aborted) return;
      switch (e.type) {
        case "start":
          this.conversationId = e.conversation_id;
          m.id = e.visitor_message_id;
          break;
        case "status":
          reply.statusText = e.text;
          break;
        case "delta":
          reply.text += e.text;
          reply.state = "streaming";
          break;
        case "sources":
          reply.sources = e.items ?? [];
          break;
        case "action":
          reply.actions.push({ type: e.action, reference: e.reference ?? null });
          this._hooks.event(e.action, { reference: e.reference });
          break;
        case "form":
          this._hooks.form(e.reason);
          break;
        case "done":
          complete = true;
          reply.answered = e.answered;
          reply.statusText = undefined;
          if (reply.text || reply.actions.length || reply.sources.length) {
            reply.id = e.message_id;
            reply.state = "done";
          } else {
            this._drop(reply);
          }
          this._setStatus(e.status);
          break;
        case "error":
          failure = new ApiError(e.retryable ? 0 : 400, e.code, e.message);
          break;
      }
      if (e.type !== "done" || reply.state === "done") this._hooks.message(reply);
    };

    const attempt = () =>
      this._api.chat(
        () => ({
          message: m.text,
          client_id: m.clientId!,
          ...(this.conversationId ? { conversation_id: this.conversationId } : {}),
        }),
        on,
        signal,
      );
    try {
      await attempt().catch((e) => {
        // The stored conversation is gone: carry on in a new one.
        if (e instanceof ApiError && e.status === 404 && this.conversationId) {
          this.conversationId = undefined;
          return attempt();
        }
        throw e;
      });
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (!complete && !signal.aborted && navigator.onLine === false) throw new ApiError(0, "offline");
    }
    if (failure && !complete) throw failure;
    // An agent took over since the last message: fetch what they already wrote.
    if (complete && before === "bot" && this.status === "human") await this.sync(this._idBefore(m)).catch(() => {});
    return complete;
  }

  /** Look on the server for the answer to `m`. True when the turn is complete. */
  private async _recover(m: Message, reply: Message, signal: AbortSignal, delays: number[]): Promise<boolean> {
    if (!this.conversationId) return false;
    for (const delay of delays) {
      if (delay) await this._sleep(delay);
      if (signal.aborted) return false;
      try {
        const res = await this._api.messages(this.conversationId, m.id ?? this._idBefore(m));
        if (signal.aborted) return false;
        let list = res.messages;
        if (!m.id) {
          const at = list.findIndex((x) => x.role === "visitor" && x.text.trim() === m.text);
          if (at < 0) continue;
          m.id = list[at].id;
          list = list.slice(at + 1);
        }
        const answer = list.find((x) => x.role === "bot");
        if (answer) {
          Object.assign(reply, this._fromServer(answer), { key: reply.key, statusText: undefined });
          this._setStatus(res.status);
          return true;
        }
        if (res.status !== "bot") {
          this._drop(reply);
          this._setStatus(res.status);
          this._merge(list, m.id);
          return true;
        }
      } catch {
        // Still offline, or the server is struggling: use the next delay.
      }
    }
    return false;
  }

  private _fail(m: Message, reply: Message, e: unknown) {
    this._drop(reply);
    const error = e instanceof ApiError ? e : new ApiError(0, "network");
    if (error.status === 402) {
      this._hooks.form("limit");
      return;
    }
    m.error =
      error.status === 429 ? this._t.tooMany
      : error.code === "offline" ? this._t.offline
      : error.code !== "network" && error.message && error.status < 500 ? error.message
      : this._t.failed;
    m.canRetry = error.status === 0 || error.status === 429 || error.status >= 500;
    this._hooks.message(m);
  }

  private _drop(m: Message) {
    const i = this.messages.indexOf(m);
    if (i >= 0) {
      this.messages.splice(i, 1);
      this._hooks.list();
    }
  }

  // ---- Replies from people ----

  /** Add unknown messages, keeping the server's order around the ones already shown. */
  private _merge(list: ServerMessage[], after?: string) {
    let at = after ? this.messages.findIndex((m) => m.id === after) + 1 : 0;
    // Notes shown locally (no id) were there before anything that arrives now.
    while (this.messages[at]?.role === "system" && !this.messages[at].id) at++;
    let changed = false;
    for (const s of list) {
      const known = this.messages.findIndex((m) => m.id === s.id);
      if (known >= 0) {
        at = known + 1;
        continue;
      }
      // The same message, shown locally before the server gave it an id.
      const local = this.messages.findIndex(
        (m, i) => i >= at && !m.id && m.role === s.role && (s.role === "bot" ? m.state === "stopped" : m.text.trim() === s.text.trim()),
      );
      if (local >= 0) {
        const m = this.messages[local];
        m.id = s.id;
        at = local + 1;
        this._hooks.message(m);
        continue;
      }
      const m = this._fromServer(s);
      this.messages.splice(at++, 0, m);
      changed = true;
      if (s.role === "agent" || s.role === "bot") this._hooks.incoming(m);
    }
    if (changed) {
      this._findAgent();
      this._hooks.list();
      this._hooks.state();
    }
  }

  /** Fetch news for the current conversation. */
  async sync(after = this._lastId()) {
    const id = this.conversationId;
    if (!id) return;
    const res = await this._api.messages(id, after);
    if (id !== this.conversationId) return;
    this._merge(res.messages, after);
    this._setStatus(res.status);
  }

  /** (Re)start polling. Called whenever visibility, status or the panel changes. */
  schedule(soon = false) {
    clearTimeout(this._pollTimer);
    const live = this.status === "waiting" || this.status === "human";
    if (!live || this.busy || this._polling || !this.conversationId || document.hidden) return;
    const base = this._hooks.watching() ? POLL_OPEN : POLL_CLOSED;
    const wait = soon ? 0 : Math.min(base * 2 ** this._pollFailures, Math.max(base, POLL_MAX));
    this._pollTimer = setTimeout(async () => {
      this._polling = true;
      try {
        await this.sync();
        this._pollFailures = 0;
      } catch {
        this._pollFailures = Math.min(this._pollFailures + 1, 5);
      }
      this._polling = false;
      this.schedule();
    }, wait);
  }

  dispose() {
    clearTimeout(this._pollTimer);
    this.conversationId = undefined;
    this._ctl?.abort();
  }

  // ---- Other actions ----

  async handoff(away: boolean) {
    if (this.busy || this.status === "waiting" || this.status === "human") return;
    if (away) return this._hooks.form("away");
    if (!this.conversationId) {
      // The handoff call needs a conversation, and the first message creates it.
      await this.send(this._t.wantPerson);
      if (!this.conversationId || this.status !== "bot" || this.messages.some((m) => m.error)) return;
    }
    this.busy = true;
    this._hooks.state();
    try {
      const res = await this._api.handoff(this.conversationId);
      if (res.message) this.note(res.message);
      this._setStatus(res.status);
      this._hooks.event("handoff_requested");
      if (res.status === "bot") this._hooks.form("away");
    } catch {
      this.note(this._t.handoffFailed);
      this._hooks.form("request");
    }
    this.busy = false;
    this._hooks.state();
    this.schedule();
  }

  async rate(m: Message, rating: Rating) {
    if (!m.id || m.feedback === rating) return;
    const previous = m.feedback;
    m.feedback = rating;
    this._hooks.message(m);
    try {
      await this._api.feedback(m.id, rating);
    } catch {
      if (m.feedback === rating) m.feedback = previous;
      this._hooks.message(m);
    }
  }

  async contact(details: ContactDetails) {
    const res = await this._api.contact(details, this.conversationId);
    this._hooks.event("contact_sent", { reference: res.reference });
    return res.reference;
  }

  async startOver() {
    await this._api.reset();
    this.clear();
  }

  clear() {
    this._ctl?.abort();
    this._ctl = null;
    clearTimeout(this._pollTimer);
    this._tab.remove("pending");
    this.messages = [];
    this.conversationId = undefined;
    this.status = "bot";
    this.agent = null;
    this.busy = false;
    this._hooks.list();
    this._hooks.state();
  }

  // ---- Helpers ----

  note(text: string) {
    this.messages.push(blank("system", text));
    this._hooks.list();
  }

  private _setStatus(status: ConversationStatus) {
    if (status === this.status) return;
    this.status = status;
    this._hooks.state();
  }

  private _findAgent() {
    this.agent = last(this.messages, (m) => m.role === "agent" && m.author)?.author ?? null;
  }

  private _lastId() {
    return last(this.messages, (m) => m.id)?.id;
  }

  private _idBefore(m: Message) {
    return last(this.messages.slice(0, this.messages.indexOf(m)), (x) => x.id)?.id;
  }

  private _fromServer(m: ServerMessage): Message {
    return {
      key: newKey(), id: m.id, role: m.role, text: m.text, author: m.author ?? null, sources: m.sources ?? [],
      actions: m.actions ?? [], feedback: m.feedback ?? null, answered: m.answered ?? null, state: "done",
    };
  }
}
