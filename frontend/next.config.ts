import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // The repository root has its own lockfile, which would otherwise be taken as the project root.
  outputFileTracingRoot: import.meta.dirname,
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["radix-ui"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
      {
        // Loaded by every customer's website. Short browser cache so fixes arrive quickly.
        source: "/:file(widget|widget-hi).js",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
          { key: "Cache-Control", value: "public, max-age=300, s-maxage=300, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
};

export default nextConfig;
