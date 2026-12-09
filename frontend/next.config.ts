import type { NextConfig } from 'next';

const backendUrl = (
  process.env.BACKEND_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  (process.env.NODE_ENV === 'development' ? 'http://localhost:4000' : '')
).replace(/\/+$/u, '');

const nextConfig: NextConfig = {
  // Keep the dev server's files separate from `next build` output.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  reactStrictMode: true,
  async rewrites() {
    if (!backendUrl) return [];
    return [{ source: '/api/:path*', destination: `${backendUrl}/api/:path*` }];
  },
  async headers() {
    return [
      { source: '/trusted/sign-in', headers: [{ key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' }] },
      { source: '/google-drive/callback', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] },
      { source: '/forgot-password', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] },
      { source: '/reset-password', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] },
    ];
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
