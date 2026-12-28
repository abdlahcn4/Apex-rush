import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["socket.io", "qrcode"],
  devIndicators: false,
  // Allow phones on the LAN to load the dev server too
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "localhost", "0.0.0.0", "*.e2b.app", "*.arena.ai", "*.vercel.app"],
  async rewrites() {
    return {
      beforeFiles: [{ source: "/", destination: "/index.html" }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
