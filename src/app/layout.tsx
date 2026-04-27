import type { Metadata } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { FirebaseProviderWrapper } from '@/components/firebase-provider-wrapper';
import { UserProfileProvider } from '@/context/user-profile-context';
import { Toaster } from '@/components/ui/toaster';
import { GoogleAnalytics } from '@/components/google-analytics';
import { CookieConsent } from '@/components/cookie-consent';
import { ServiceWorkerRegister } from '@/components/sw-register';
import { CapacitorInit } from '@/components/capacitor-init';
import './globals.css';

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
  themeColor: '#000000',
};

export const metadata: Metadata = {
  title: 'Vidana | Una experiencia de comedor corporativo más inteligente',
  description: 'Impulsada por tecnología, diseñada para tu gente. Comedores, cafeterías y micro markets corporativos en México. Más de 2 millones de comidas servidas a empresas líderes.',
  keywords: ['comedor corporativo', 'comedores industriales', 'cafetería empresarial', 'micro market', 'alimentación corporativa', 'servicio de comedor', 'Vidana', 'México', 'comedor corporativo CDMX', 'servicio de alimentación empresarial'],
  authors: [{ name: 'Vidana', url: 'https://vidana.com.mx' }],
  creator: 'Vidana',
  publisher: 'Vidana',
  robots: { index: true, follow: true, googleBot: { index: true, follow: true } },
  formatDetection: { telephone: false, email: false, address: false },
  metadataBase: new URL('https://vidana.com.mx'),
  alternates: {
    canonical: '/',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-48.png', sizes: '48x48', type: 'image/png' },
      { url: '/favicon-96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icon.png', sizes: '64x64', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
  },
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Vidana',
  },
  openGraph: {
    title: 'Vidana | Una experiencia de comedor corporativo más inteligente',
    description: 'Impulsada por tecnología, diseñada para tu gente. Comedores, cafeterías y micro markets corporativos en México.',
    url: 'https://vidana.com.mx',
    siteName: 'Vidana',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'Vidana - Comedor corporativo inteligente',
      },
    ],
    locale: 'es_MX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Vidana | Una experiencia de comedor corporativo más inteligente',
    description: 'Impulsada por tecnología, diseñada para tu gente. Comedores, cafeterías y micro markets corporativos en México.',
    images: ['/og-image.jpg'],
  },
  category: 'food service',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <head>
        <link rel="preconnect" href="https://images.unsplash.com" />
        <link rel="dns-prefetch" href="https://images.unsplash.com" />
        <link rel="preconnect" href="https://www.googletagmanager.com" />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        {/* Organization schema */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'Organization',
              name: 'Vidana',
              url: 'https://vidana.com.mx',
              logo: 'https://vidana.com.mx/logos/logo.png',
              description: 'Alimentaci\u00f3n corporativa de punta a punta. Comedores, cafeter\u00edas y micro markets dise\u00f1ados para el bienestar de tu equipo.',
              email: 'hola@vidana.com.mx',
              foundingDate: '2022',
              sameAs: [
                'https://instagram.com/vidana_mx',
              ],
              contactPoint: {
                '@type': 'ContactPoint',
                email: 'hola@vidana.com.mx',
                contactType: 'sales',
                availableLanguage: 'Spanish',
              },
              areaServed: {
                '@type': 'Country',
                name: 'M\u00e9xico',
              },
              serviceType: ['Comedores corporativos', 'Comedores industriales', 'Cafeter\u00edas empresariales', 'Micro markets'],
              numberOfEmployees: { '@type': 'QuantitativeValue', minValue: 10, maxValue: 50 },
            }),
          }}
        />
        {/* WebSite schema — enables Google sitelinks */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'Vidana',
              url: 'https://vidana.com.mx',
              inLanguage: 'es-MX',
            }),
          }}
        />
        {/* FoodService schema — rich results for food service */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'FoodService',
              name: 'Vidana',
              url: 'https://vidana.com.mx',
              description: 'Servicio de comedores corporativos, cafeter\u00edas empresariales y micro markets en M\u00e9xico.',
              areaServed: [
                { '@type': 'City', name: 'Ciudad de M\u00e9xico' },
                { '@type': 'Country', name: 'M\u00e9xico' },
              ],
              provider: {
                '@type': 'Organization',
                name: 'Vidana',
              },
            }),
          }}
        />
      </head>
      <body className="font-sans antialiased">
        <GoogleAnalytics />
        <ServiceWorkerRegister />
        <CapacitorInit />
        <FirebaseProviderWrapper>
          <UserProfileProvider>
            {children}
            <Toaster />
            <CookieConsent />
          </UserProfileProvider>
        </FirebaseProviderWrapper>
      </body>
    </html>
  );
}
