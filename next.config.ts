
import type {NextConfig} from 'next';
import {withSentryConfig} from '@sentry/nextjs';

const nextConfig: NextConfig = {
  // Force Node.js to resolve Firebase using its `node` export instead of
  // Turbopack loading the browser bundle, which calls localStorage at module level.
  serverExternalPackages: ['firebase', '@firebase/auth', '@firebase/firestore', '@firebase/app'],
  // Hide Next.js version from response headers (X-Powered-By)
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: false,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'studio-2129569698-d805d.firebasestorage.app',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.letseat.mx',
        port: '',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    const securityHeaders = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-DNS-Prefetch-Control', value: 'on' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      // HSTS — force HTTPS for 1 year, include subdomains
      { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
    ];

    const cspValue = [
      "default-src 'self'",
      // App Check (reCAPTCHA v3): script + frame from www.google.com / www.gstatic.com
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' *.firebaseapp.com *.googleapis.com apis.google.com *.googletagmanager.com www.google.com www.gstatic.com",
      "style-src 'self' 'unsafe-inline'",
      "worker-src 'self' blob:",
      "img-src 'self' data: blob: images.unsplash.com picsum.photos placehold.co *.firebasestorage.app firebasestorage.googleapis.com *.googleusercontent.com *.google-analytics.com *.googletagmanager.com images.letseat.mx",
      // App Check: reCAPTCHA v3 mints tokens via XHR to www.google.com (added below);
      // the App Check token exchange endpoint (content-firebaseappcheck.googleapis.com)
      // is already covered by the *.googleapis.com wildcard.
      "connect-src 'self' *.firebaseio.com *.googleapis.com *.cloudfunctions.net *.run.app wss://*.firebaseio.com *.vidana.com.mx *.google-analytics.com *.analytics.google.com *.googletagmanager.com *.ingest.us.sentry.io *.sentry.io www.google.com",
      "font-src 'self' fonts.gstatic.com",
      "frame-src *.firebaseapp.com accounts.google.com www.google.com",
    ].join('; ');

    return [
      // HTML pages: full security headers + CSP
      {
        source: '/((?!.*\\.).*)',  // matches paths WITHOUT a file extension (pages, not assets)
        headers: [
          ...securityHeaders,
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: cspValue },
        ],
      },
      // API routes
      {
        source: '/api/:path*',
        headers: [
          ...securityHeaders,
          { key: 'Content-Security-Policy', value: cspValue },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG || 'vidana-xv',
  project: process.env.SENTRY_PROJECT || 'vidana-web',
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  disableLogger: true,
  automaticVercelMonitors: false,
});
