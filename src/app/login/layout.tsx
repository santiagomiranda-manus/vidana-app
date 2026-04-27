import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Iniciar sesión | Vidana',
  description:
    'Accede a Vidana — la plataforma de comedor corporativo para empleados, administradores y proveedores. Inicia sesión con tu correo o Google.',
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
