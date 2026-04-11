'use client';

import { Logo } from '@/components/logo';

export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6">
      <div className="text-center max-w-md">
        <div className="flex justify-center mb-8">
          <Logo />
        </div>
        <div className="h-12 w-12 mx-auto mb-4 rounded-full bg-destructive/10 flex items-center justify-center">
          <span className="text-xl">!</span>
        </div>
        <h1 className="text-xl font-semibold">Algo salió mal</h1>
        <p className="text-sm text-muted-foreground mt-2">
          Ocurrió un error inesperado. Por favor intenta de nuevo.
        </p>
        <div className="mt-8">
          <button
            onClick={reset}
            className="rounded-xl bg-primary px-6 py-2.5 text-sm font-medium text-white hover:bg-primary/90 transition-colors"
          >
            Intentar de nuevo
          </button>
        </div>
        <p className="text-xs text-muted-foreground mt-12">
          Si el problema persiste, contacta a hola@vidana.com.mx
        </p>
      </div>
    </div>
  );
}
