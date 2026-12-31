import type { NextConfig } from "next";
function devAllowedOrigins(): string[] {
  return (process.env.PIKO_DEV_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .flatMap((entry) => {
      try {
        const parsed = new URL(entry);
        return parsed.protocol === "http:" && parsed.hostname ? [parsed.hostname] : [];
      } catch {
        return /^[a-z0-9.-]+$/i.test(entry) ? [entry] : [];
      }
    });
}

const config: NextConfig = {
  distDir: process.env.PIKO_BUILD_DIR || ".next",
  poweredByHeader: false,
  allowedDevOrigins: devAllowedOrigins(),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};
export default config;
