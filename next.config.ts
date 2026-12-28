import { withBotId } from "botid/next/config";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["nodejieba", "undici"],
  outputFileTracingIncludes: {
    "/api/**": [
      "./node_modules/nodejieba/submodules/cppjieba/dict/*",
      "./node_modules/nodejieba/build/Release/nodejieba.node",
    ],
  },
  cacheComponents: true,
  partialPrefetching: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: {
    remotePatterns: [
      {
        hostname: "avatar.vercel.sh",
      },
      {
        protocol: "https",
        //https://nextjs.org/docs/messages/next-image-unconfigured-host
        hostname: "*.public.blob.vercel-storage.com",
      },
      {
        protocol: "https",
        hostname: "*.siliconflow.cn",
      },
    ],
  },
};

export default withBotId(nextConfig);
