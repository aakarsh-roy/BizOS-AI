import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, apiUrl } from "@/lib/api";

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

const reply = (status: number, body: unknown, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers });
const expired = () => reply(401, { error: { code: "session_expired", message: "Log in", fields: null }, request_id: "r1" });

function mockFetch(handler: Handler) {
  const mock = vi.fn((url: string, init: RequestInit) => Promise.resolve(handler(url, init)));
  vi.stubGlobal("fetch", mock);
  return mock;
}

const callsTo = (mock: ReturnType<typeof mockFetch>, url: string) => mock.mock.calls.filter(([called]) => called === url);

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("requests", () => {
  it("leaves empty filters out of the address", () => {
    expect(apiUrl("/leads", { q: "a b", status: "", page: 2, assignee: null })).toBe("/api/leads?q=a+b&page=2");
  });

  it("marks changes with the CSRF header, but not reads", async () => {
    const mock = mockFetch(() => reply(200, {}));
    await api.get("/leads");
    await api.post("/leads", { name: "A" });
    expect(mock.mock.calls[0][1].headers).not.toHaveProperty("X-Requested-With");
    expect(mock.mock.calls[1][1].headers).toMatchObject({ "X-Requested-With": "bizos", "Content-Type": "application/json" });
  });

  it("turns an API error into a readable ApiError", async () => {
    mockFetch(() =>
      reply(
        429,
        { error: { code: "rate_limited", message: "Slow down", fields: { email: "Too many tries" } }, request_id: "req_1" },
        { "Retry-After": "30" },
      ),
    );
    const error = await api.post("/auth/login", {}).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "rate_limited",
      message: "Slow down",
      status: 429,
      fields: { email: "Too many tries" },
      requestId: "req_1",
      retryAfter: 30,
    });
  });

  it("explains a page from a gateway instead of failing on its HTML", async () => {
    mockFetch(() => new Response("<html>Bad gateway</html>", { status: 502 }));
    await expect(api.get("/leads")).rejects.toMatchObject({ code: "unavailable", status: 502 });
  });

  it("explains a lost connection", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api.get("/leads")).rejects.toMatchObject({ code: "network" });
  });

  it("explains a connection that breaks in the middle of the answer", async () => {
    mockFetch(() => new Response('{"items": [', { status: 200 }));
    await expect(api.get("/leads")).rejects.toMatchObject({ code: "network", status: 0 });
  });
});

describe("session renewal", () => {
  it("renews once for calls that fail together, then repeats them", async () => {
    let valid = false;
    const mock = mockFetch(async (url) => {
      if (url === "/api/auth/refresh") {
        await new Promise((resolve) => setTimeout(resolve, 10));
        valid = true;
        return reply(200, { user: {} });
      }
      return valid ? reply(200, { url }) : expired();
    });
    const results = await Promise.all([api.get("/leads"), api.get("/tickets"), api.get("/team")]);
    expect(results).toEqual([{ url: "/api/leads" }, { url: "/api/tickets" }, { url: "/api/team" }]);
    expect(callsTo(mock, "/api/auth/refresh")).toHaveLength(1);
  });

  it("gives up when renewal is refused", async () => {
    const mock = mockFetch(expired);
    await expect(api.get("/leads", { redirectToLogin: false })).rejects.toMatchObject({ code: "session_expired", status: 401 });
    expect(callsTo(mock, "/api/leads")).toHaveLength(1);
    expect(callsTo(mock, "/api/auth/refresh")).toHaveLength(1);
  });

  it("does not log anyone out when the server is down during renewal", async () => {
    mockFetch((url) => (url === "/api/auth/refresh" ? new Response("", { status: 503 }) : expired()));
    await expect(api.get("/leads")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("does not try to renew after a wrong password", async () => {
    const mock = mockFetch(() => reply(401, { error: { code: "invalid_credentials", message: "No match", fields: null } }));
    await expect(api.post("/auth/login", {})).rejects.toMatchObject({ code: "invalid_credentials" });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("renews before a stream starts too", async () => {
    let valid = false;
    mockFetch((url) => {
      if (url === "/api/auth/refresh") {
        valid = true;
        return reply(200, {});
      }
      return valid ? new Response('data: {"type":"done"}\n\n') : expired();
    });
    const events = [];
    for await (const event of api.stream("/chat/test", { message: "Hi" })) events.push(event);
    expect(events).toEqual([{ type: "done" }]);
  });
});
