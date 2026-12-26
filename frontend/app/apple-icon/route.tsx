import { ImageResponse } from "next/og";
import { brandIconSvg } from "@/lib/brand-icon";

export const dynamic = "force-dynamic";

export function GET() {
  const source = `data:image/svg+xml;base64,${Buffer.from(brandIconSvg(false)).toString("base64")}`;
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  return new ImageResponse(<img src={source} width={180} height={180} />, {
    width: 180,
    height: 180,
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
