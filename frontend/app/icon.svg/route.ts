import { brandIconSvg } from "@/lib/brand-icon";

export const dynamic = "force-dynamic";

export function GET() {
  return new Response(brandIconSvg(), {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" },
  });
}
