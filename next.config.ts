import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  serverExternalPackages: ['chokidar'],
  experimental: {
    turbopackFileSystemCacheForDev: false,
  },
};

export default nextConfig;
