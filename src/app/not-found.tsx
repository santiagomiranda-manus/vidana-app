import Link from 'next/link';
import { Logo } from '@/components/logo';

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6">
      <div className="text-center max-w-md">
        <div className="flex justify-center mb-8">
          <Logo />
        </div>
        <p className="text-7xl font-bold text-primary font-mono">404</p>
        <h1 className="text-xl font-semibold mt-4">Página no encontrada</h1>
        <p className="text-sm text-muted-foreground mt-2">
          La página que buscas no existe o fue movida.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link
            href="/"
            className="rounded-xl bg-primary px-6 py-2.5 text-sm font-medium text-white hover:bg-primary/90 transition-colors"
          >
            Ir al inicio
          </Link>
          <Link
            href="/login"
            className="rounded-xl border border-border px-6 py-2.5 text-sm font-medium hover:bg-muted transition-colors"
          >
            Iniciar sesión
          </Link>
        </div>
        <p className="text-xs text-muted-foreground mt-12">
          vidana.com.mx
        </p>
      </div>
    </div>
  );
}
