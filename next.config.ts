import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['chokidar'],
  experimental: {
    turbopackFileSystemCacheForDev: false,
  },
};

export default nextConfig;
