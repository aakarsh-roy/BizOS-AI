import type { NextRequest } from "next/server";
import { apiOrigin } from "@/lib/api-origin";

/* The example shop website, served by the backend while a demo workspace is installed. */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const response = await fetch(apiOrigin() + request.nextUrl.pathname, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) return new Response("This page could not be found.", { status: 404 });
  const headers = new Headers({ "content-type": "text/html; charset=utf-8" });
  const policy = response.headers.get("content-security-policy");
  if (policy) headers.set("content-security-policy", policy);
  return new Response(response.body, { headers });
}
