import { SseParser } from "./sse";
import type { SafeStore } from "./storage";
import type { ContactDetails, ConversationStatus, Rating, ServerMessage, SessionResponse, StreamEvent } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message = "",
    public fields: Record<string, string> | null = null,
  ) {
    super(message);
  }
}

export interface ChatRequest {
  message: string;
  conversation_id?: string;
  client_id: string;
}

export interface Transport {
  /** Streams events. Resolves when the stream ends, rejects with ApiError or a network error. */
  chat(body: () => ChatRequest, onEvent: (e: StreamEvent) => void, signal: AbortSignal): Promise<void>;
  messages(conversationId: string, after?: string): Promise<{ messages: ServerMessage[]; status: ConversationStatus }>;
  feedback(messageId: string, rating: Rating): Promise<unknown>;
  handoff(conversationId?: string): Promise<{ conversation_id: string; status: ConversationStatus; message: string }>;
  contact(details: ContactDetails, conversationId?: string): Promise<{ reference: string }>;
  reset(): Promise<unknown>;
  deleteMe(): Promise<unknown>;
  /** The visitor used the chat: from now on, keep their session between pages. */
  remember(): void;
  /** Drop the visitor's session from memory and storage. */
  forget(): void;
}

const JSON_TIMEOUT = 20_000;
/** Longest silence allowed on a stream; keep-alives count as activity. */
const STREAM_TIMEOUT = 45_000;

export class Api implements Transport {
  private _token = "";
  private _resume: string | null;
  private _connecting: Promise<SessionResponse> | null = null;
  /** The resume token is stored only once the visitor uses the chat. */
  private _persist: boolean;
  onSession: (s: SessionResponse) => void = () => {};

  constructor(private _base: string, private _botId: string, private _store: SafeStore) {
    this._resume = _store.get("resume");
    this._persist = !!this._resume;
  }

  remember() {
    this._persist = true;
    if (this._resume) this._store.set("resume", this._resume);
  }

  forget() {
    this._token = "";
    this._resume = null;
    this._persist = false;
    this._store.remove("resume");
  }

  connect(): Promise<SessionResponse> {
    this._connecting ??= this._openSession().finally(() => {
      this._connecting = null;
    });
    return this._connecting;
  }

  private async _openSession(): Promise<SessionResponse> {
    // Another tab may hold a newer token, or may have deleted the visitor's data.
    if (this._persist) this._resume = this._store.get("resume");
    const session = await this._json<SessionResponse>("POST", "/widget/session", () => ({
      bot_id: this._botId,
      ...(this._resume ? { resume_token: this._resume } : {}),
      page_url: location.origin + location.pathname,
    }), false);
    this._token = session.token;
    this._resume = session.resume_token;
    if (this._persist && this._resume) this._store.set("resume", this._resume);
    this.onSession(session);
    return session;
  }

  private async _request(method: string, path: string, body: (() => unknown) | null, signal: AbortSignal, auth = true): Promise<Response> {
    for (let retried = false; ; retried = true) {
      if (auth && !this._token) await this.connect();
      const used = this._token;
      const res = await fetch(this._base + path, {
        method,
        signal,
        credentials: "omit",
        cache: "no-store",
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(auth ? { Authorization: `Bearer ${used}` } : {}),
        },
        body: body ? JSON.stringify(body()) : undefined,
      });
      if (res.ok) return res;
      if (res.status === 401 && auth && !retried) {
        if (this._token === used) await this.connect();
        continue;
      }
      const error = (await res.json().catch(() => null))?.error;
      throw new ApiError(res.status, error?.code ?? "http_error", error?.message ?? "", error?.fields ?? null);
    }
  }

  private async _json<T>(method: string, path: string, body: (() => unknown) | null = null, auth = true): Promise<T> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), JSON_TIMEOUT);
    try {
      const res = await this._request(method, path, body, ctl.signal, auth);
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async chat(body: () => ChatRequest, onEvent: (e: StreamEvent) => void, signal: AbortSignal) {
    const ctl = new AbortController();
    const abort = () => ctl.abort();
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort);
    let timer = setTimeout(abort, STREAM_TIMEOUT);
    try {
      const res = await this._request("POST", "/widget/chat", body, ctl.signal);
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      const parser = new SseParser();
      for (;;) {
        const { done, value } = await reader.read();
        clearTimeout(timer);
        if (done) break;
        timer = setTimeout(abort, STREAM_TIMEOUT);
        parser.push(decoder.decode(value, { stream: true })).forEach(onEvent);
      }
      parser.push(decoder.decode()).concat(parser.flush()).forEach(onEvent);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }

  messages(conversationId: string, after?: string) {
    const query = new URLSearchParams({ conversation_id: conversationId, ...(after ? { after } : {}) });
    return this._json<{ messages: ServerMessage[]; status: ConversationStatus }>("GET", `/widget/messages?${query}`);
  }
  feedback(message_id: string, rating: Rating) {
    return this._json("POST", "/widget/feedback", () => ({ message_id, rating }));
  }
  handoff(conversation_id?: string) {
    return this._json<{ conversation_id: string; status: ConversationStatus; message: string }>("POST", "/widget/handoff", () => ({ conversation_id }));
  }
  contact(details: ContactDetails, conversation_id?: string) {
    return this._json<{ reference: string }>("POST", "/widget/contact", () => ({
      ...details,
      ...(conversation_id ? { conversation_id } : {}),
    }));
  }
  reset() {
    return this._json("POST", "/widget/reset");
  }
  deleteMe() {
    return this._json("DELETE", "/widget/me");
  }
}
