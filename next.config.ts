import type { NextConfig } from 'next';

const isProduction = process.env.NODE_ENV === 'production';

// Static security headers. The Content-Security-Policy (with a per-request
// nonce) is set in src/proxy.ts.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    // The walk-through may use device tilt on phones; nothing else is requested.
    value:
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), accelerometer=(self), gyroscope=(self)',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ...(isProduction
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]
    : []),
];

const nextConfig: NextConfig = {
  // Lets several isolated builds and dev servers run side by side (tests, QA).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  // This app lives in a folder of a larger repository: keep Turbopack inside it.
  turbopack: { root: process.cwd() },
  reactStrictMode: true,
  // `next dev` refuses its own scripts to any host it was not told about, so a
  // page opened at http://127.0.0.1 (or the PC's network address from a phone)
  // would never become interactive. Add more with DEV_ORIGINS=192.168.1.20,...
  allowedDevOrigins: [
    '127.0.0.1',
    ...(process.env.DEV_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  ],
  // The database driver and the mailer must stay on the server.
  serverExternalPackages: ['postgres', 'nodemailer'],
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        // Pre-built photographs carry a content hash in their file name.
        source: '/media/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        // Dashboard and API responses must never be cached by browsers or CDNs.
        source: '/(admin|api)/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        // The dashboard is never for search engines. Also set in src/proxy.ts,
        // which does not run for prefetch requests.
        source: '/admin/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ];
  },
};

export default nextConfig;
