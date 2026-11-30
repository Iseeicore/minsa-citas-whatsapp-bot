import type { NextConfig } from "next";
import { PORTAL_SENSITIVE_ACCESS_PATH_PATTERN } from "@/lib/constants/regex/verificacion";

const nextConfig: NextConfig = {
  ...(process.env.NEXT_OUTPUT_STANDALONE === "true" ? { output: "standalone" as const } : {}),
  images: { unoptimized: true },
  logging: { incomingRequests: { ignore: [PORTAL_SENSITIVE_ACCESS_PATH_PATTERN] } },
};

export default nextConfig;
