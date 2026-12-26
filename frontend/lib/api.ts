import { readEvents } from "./sse";

const BASE = "/api";
const TIMEOUT_MS = 30_000;
const REFRESHED_AT = "session-refreshed-at";

/** Calls that answer 401 for their own reasons, so refreshing the session cannot help. */
const NO_REFRESH = /^\/auth\/(login|register|refresh|logout|forgot-password|reset-password|accept-invite|invite)/;

export type Params = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  params?: Params;
  signal?: AbortSignal;
  /** Set to false on public pages: a missing session then throws instead of opening /login. */
  redirectToLogin?: boolean;
  timeoutMs?: number;
}

/** Every failed call throws this. `message` is always safe to show to the owner. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fields: Record<string, string>;
  readonly requestId: string | null;
  readonly retryAfter: number | null;

  constructor(init: {
    code: string;
    message: string;
    status?: number;
    fields?: Record<string, string> | null;
    requestId?: string | null;
    retryAfter?: number | null;
  }) {
    super(init.message);
    this.name = "ApiError";
    this.code = init.code;
    this.status = init.status ?? 0;
    this.fields = init.fields ?? {};
    this.requestId = init.requestId ?? null;
    this.retryAfter = init.retryAfter ?? null;
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** The plan does not include this. The way forward is the billing page. */
export function isLimit(error: unknown): boolean {
  return error instanceof ApiError && error.code === "limit_reached";
}

export function apiUrl(path: string, params?: Params): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== null && value !== undefined && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return `${BASE}${path}${text ? `?${text}` : ""}`;
}

async function toError(response: Response): Promise<ApiError> {
  const retryAfter = Number(response.headers.get("Retry-After")) || null;
  try {
    const body = await response.json();
    if (typeof body?.error?.message === "string") {
      return new ApiError({
        code: body.error.code,
        message: body.error.message,
        fields: body.error.fields,
        requestId: body.request_id,
        status: response.status,
        retryAfter,
      });
    }
  } catch {
    // Not JSON: the server behind the site is down or a gateway answered.
  }
  return new ApiError({
    code: "unavailable",
    message: "The server is not responding right now. Please try again in a minute.",
    status: response.status,
    retryAfter,
  });
}

const unreachable = () =>
  new ApiError({ code: "network", message: "We couldn't reach the server. Check your internet connection and try again." });

let refreshing: Promise<boolean> | null = null;

function lastRefresh(): number {
  try {
    return Number(localStorage.getItem(REFRESHED_AT)) || 0;
  } catch {
    return 0;
  }
}

async function refreshOnce(startedAt: number): Promise<boolean> {
  // Another tab renewed the session while this one waited. Doing it again would
  // reuse an old refresh cookie, which the server treats as theft.
  if (lastRefresh() > startedAt) return true;
  const response = await fetch(`${BASE}/auth/refresh`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "X-Requested-With": "bizos" },
  });
  if (response.ok) {
    try {
      localStorage.setItem(REFRESHED_AT, String(Date.now()));
    } catch {
      // Storage can be blocked. Tabs then refresh on their own.
    }
    return true;
  }
  if (response.status >= 500) throw await toError(response);
  return false;
}

/** Renews the session once, no matter how many calls failed at the same moment. */
function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    const startedAt = Date.now();
    const run = () => refreshOnce(startedAt);
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    refreshing = Promise.resolve(locks ? locks.request("session-refresh", run) : run()).finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

function openLogin() {
  const { pathname, search } = window.location;
  // A full page load on purpose: it clears everything the previous session had in memory.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?next=${encodeURIComponent(pathname + search)}&expired=1`);
}

async function send(method: string, path: string, body: unknown, options: RequestOptions, stream = false) {
  const headers: Record<string, string> = { Accept: stream ? "text/event-stream" : "application/json" };
  if (method !== "GET") headers["X-Requested-With"] = "bizos";
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  const signals: AbortSignal[] = [];
  if (options.signal) signals.push(options.signal);
  // A stream may run longer than the limit; the caller stops it with `signal`.
  if (!stream) signals.push(AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS));

  const attempt = async () => {
    try {
      return await fetch(apiUrl(path, options.params), {
        method,
        headers,
        credentials: "same-origin",
        body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
        signal: signals.length ? AbortSignal.any(signals) : undefined,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      const timedOut = error instanceof DOMException && error.name === "TimeoutError";
      throw timedOut ? new ApiError({ code: "timeout", message: "This is taking too long. Please try again." }) : unreachable();
    }
  };

  let response = await attempt();
  if (response.status === 401 && !NO_REFRESH.test(path)) {
    let renewed: boolean;
    try {
      renewed = await refreshSession();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw unreachable();
    }
    if (renewed) {
      response = await attempt();
    } else {
      if (options.redirectToLogin !== false) openLogin();
      throw new ApiError({
        code: "session_expired",
        message: "You have been logged out. Please log in again.",
        status: 401,
      });
    }
  }
  if (!response.ok) throw await toError(response);
  return response;
}

async function json<T>(method: string, path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  const response = await send(method, path, body, options);
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    // The connection broke in the middle of the answer.
    throw unreachable();
  }
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => json<T>("GET", path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) => json<T>("POST", path, body, options),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) => json<T>("PUT", path, body, options),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) => json<T>("PATCH", path, body, options),
  delete: <T>(path: string, body?: unknown, options?: RequestOptions) => json<T>("DELETE", path, body, options),

  /** Sends one file as multipart field `file`. */
  upload: <T>(path: string, file: File, options?: RequestOptions) => {
    const form = new FormData();
    form.append("file", file);
    return json<T>("POST", path, form, { timeoutMs: 120_000, ...options });
  },

  /** Sends JSON and yields events as they arrive. Abort `signal` or leave the loop to stop. */
  async *stream<T>(path: string, body: unknown, options: RequestOptions = {}): AsyncGenerator<T, void, void> {
    const response = await send("POST", path, body, options, true);
    if (!response.body) return;
    yield* readEvents<T>(response.body);
  },

  /** Downloads an export with the session, then saves it. */
  async download(path: string, filename: string, options: RequestOptions = {}): Promise<void> {
    const response = await send("GET", path, undefined, { timeoutMs: 120_000, ...options });
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};
