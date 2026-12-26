import { ImageResponse } from "next/og";
import { getBrand } from "@/lib/brand";
import { readableInk } from "@/lib/brand-color";
import { brandIconSvg } from "@/lib/brand-icon";

export const dynamic = "force-dynamic";
export const alt = "A chatbot that knows your business";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  const { name, color } = getBrand();
  const icon = `data:image/svg+xml;base64,${Buffer.from(brandIconSvg()).toString("base64")}`;
  const bubble = { display: "flex", borderRadius: 12, padding: "20px 28px", fontSize: 30, maxWidth: 660 } as const;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: "#f4f6f7",
        color: "#111a1c",
        padding: 72,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 36 }}>
        { }
        <img src={icon} width={56} height={56} alt="" />
        {name}
      </div>
      <div style={{ display: "flex", fontSize: 68, lineHeight: 1.1, letterSpacing: -2, maxWidth: 940 }}>
        Someone at your website&apos;s front desk, day and night
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ ...bubble, alignSelf: "flex-end", background: color, color: readableInk(color) }}>
          Are you open on Sunday?
        </div>
        <div style={{ ...bubble, alignSelf: "flex-start", background: "#ffffff", border: "2px solid #d8dfe2" }}>Yes, from 11 am to 6 pm.</div>
      </div>
    </div>,
    size,
  );
}
