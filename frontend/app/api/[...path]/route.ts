import type { NextRequest } from "next/server";
import { apiOrigin } from "@/lib/api-origin";

/*
  Sends every /api call to the backend, so the browser talks to one domain and
  session cookies stay first-party. This is a route handler and not a rewrite in
  next.config.ts because rewrites are fixed at build time: one image must work
  with any API_INTERNAL_URL. Bodies are streamed in both directions.
*/
export const dynamic = "force-dynamic";

/** Belong to one connection, or describe an encoding that fetch() has already undone. */
const HOP_BY_HOP = ["connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authorization"];

async function forward(request: NextRequest): Promise<Response> {
  const headers = new Headers(request.headers);
  for (const name of [...HOP_BY_HOP, "host", "content-length", "accept-encoding", "expect"]) headers.delete(name);
  // The backend sees the address visitors use, which it needs for origin checks and links.
  headers.set("x-forwarded-host", request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "");

  let response: Response;
  try {
    const init: RequestInit & { duplex: "half" } = {
      method: request.method,
      headers,
      body: request.body,
      duplex: "half",
      redirect: "manual",
      cache: "no-store",
      // When the visitor presses Stop or leaves, the backend stops working too.
      signal: request.signal,
    };
    response = await fetch(apiOrigin() + request.nextUrl.pathname + request.nextUrl.search, init);
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("API not reachable:", error instanceof Error ? (error.cause ?? error.message) : error);
    return Response.json(
      {
        error: {
          code: "unavailable",
          message: "The server is not responding right now. Please try again in a minute.",
          fields: null,
        },
        request_id: null,
      },
      { status: 502 },
    );
  }

  const replyHeaders = new Headers(response.headers);
  for (const name of [...HOP_BY_HOP, "content-length", "content-encoding"]) replyHeaders.delete(name);
  if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
    // Keeps this server, and nginx in front of it, from holding back streamed answers.
    replyHeaders.set("cache-control", "no-cache, no-transform");
    replyHeaders.set("x-accel-buffering", "no");
  }
  return new Response(response.body, { status: response.status, headers: replyHeaders });
}

export {
  forward as DELETE,
  forward as GET,
  forward as HEAD,
  forward as OPTIONS,
  forward as PATCH,
  forward as POST,
  forward as PUT,
};
