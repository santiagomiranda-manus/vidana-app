
import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  // Force Node.js to resolve Firebase using its `node` export instead of
  // Turbopack loading the browser bundle, which calls localStorage at module level.
  serverExternalPackages: ['firebase', '@firebase/auth', '@firebase/firestore', '@firebase/app'],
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
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' *.firebaseapp.com *.googleapis.com apis.google.com",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: images.unsplash.com picsum.photos placehold.co *.firebasestorage.app firebasestorage.googleapis.com *.googleusercontent.com",
              "connect-src 'self' *.firebaseio.com *.googleapis.com *.cloudfunctions.net *.run.app wss://*.firebaseio.com *.vidana.com.mx",
              "font-src 'self' fonts.gstatic.com",
              "frame-src *.firebaseapp.com accounts.google.com",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
