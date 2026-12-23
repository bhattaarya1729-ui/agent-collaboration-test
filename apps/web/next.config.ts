import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Backend package lives at the repo root; keep Next's tracing root at apps/web.
  outputFileTracingRoot: path.join(__dirname),
};

export default nextConfig;
