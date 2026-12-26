import type { NextConfig } from 'next';

// The browser talks to the API through this same-origin proxy, so the refresh
// cookie is first-party and no CORS setup is needed.
const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      { source: '/health', destination: `${apiUrl}/health` },
    ];
  },
};

export default config;
