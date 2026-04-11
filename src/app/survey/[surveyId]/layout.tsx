import type { Metadata } from 'next';

// Force dynamic rendering so we can fetch survey data at request time
export const dynamic = 'force-dynamic';

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ surveyId: string }>;
}

export async function generateMetadata({ params }: LayoutProps): Promise<Metadata> {
  const { surveyId } = await params;
  const baseUrl = 'https://vidana.com.mx';

  // Default metadata if Firestore fetch fails
  const defaults: Metadata = {
    title: 'Encuesta de Satisfacción | Vidana',
    description: 'Comparte tu opinión sobre el servicio de comedor. Tus respuestas son anónimas y nos ayudan a mejorar.',
    openGraph: {
      title: 'Encuesta de Satisfacción | Vidana',
      description: 'Comparte tu opinión sobre el servicio de comedor. Tus respuestas son anónimas.',
      url: `${baseUrl}/survey/${surveyId}`,
      siteName: 'Vidana',
      images: [{ url: `${baseUrl}/og-image.jpg`, width: 1200, height: 630, alt: 'Vidana - Encuesta de Satisfacción' }],
      locale: 'es_MX',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: 'Encuesta de Satisfacción | Vidana',
      description: 'Comparte tu opinión sobre el servicio de comedor. Tus respuestas son anónimas.',
      images: [`${baseUrl}/og-image.jpg`],
    },
  };

  try {
    // Dynamic import to avoid bundling firebase-admin at build time
    const { getApps, initializeApp, getApp } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');

    if (getApps().length === 0) initializeApp();
    else getApp();

    const db = getFirestore();
    const snap = await db.doc(`surveys/${surveyId}`).get();

    if (!snap.exists) return defaults;

    const data = snap.data();
    const surveyName = data?.name ?? 'Encuesta de Satisfacción';
    const questionCount = data?.questions?.length ?? 0;

    const title = `${surveyName} | Vidana`;
    const description = `Comparte tu opinión${questionCount > 0 ? ` (${questionCount} preguntas)` : ''}. Tus respuestas son anónimas y nos ayudan a mejorar.`;

    return {
      title,
      description,
      openGraph: {
        title,
        description,
        url: `${baseUrl}/survey/${surveyId}`,
        siteName: 'Vidana',
        images: [{ url: `${baseUrl}/og-image.jpg`, width: 1200, height: 630, alt: `Vidana - ${surveyName}` }],
        locale: 'es_MX',
        type: 'website',
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: [`${baseUrl}/og-image.jpg`],
      },
    };
  } catch (err) {
    console.error('[survey/layout] Error fetching survey metadata:', err);
    return defaults;
  }
}

export default function SurveyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
