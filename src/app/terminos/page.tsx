import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/logo';

export const metadata: Metadata = {
  title: 'Términos y Condiciones | Vidana',
  description: 'Términos y condiciones de uso de la plataforma Vidana.',
};

export default function TerminosPage() {
  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b">
        <div className="mx-auto max-w-3xl px-6 py-4 flex items-center justify-between">
          <Link href="/">
            <Logo />
          </Link>
          <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
            Volver al inicio
          </Link>
        </div>
      </header>

      {/* Content */}
      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-bold mb-2">Términos y Condiciones</h1>
        <p className="text-sm text-muted-foreground mb-8">
          Última actualización: abril 2026
        </p>

        <div className="prose prose-sm max-w-none space-y-6 text-muted-foreground [&_h2]:text-foreground [&_h2]:font-semibold [&_h2]:text-lg [&_h2]:mt-8 [&_h2]:mb-3 [&_p]:leading-relaxed [&_ul]:ml-4 [&_ul]:list-disc [&_li]:mb-1">
          <p>
            Bienvenido a Vidana. Al acceder y utilizar nuestra plataforma (vidana.com.mx), usted acepta los presentes Términos y Condiciones. Le recomendamos leerlos detenidamente.
          </p>

          <h2>1. Definiciones</h2>
          <ul>
            <li><strong>Plataforma:</strong> El sitio web vidana.com.mx y todas sus funcionalidades.</li>
            <li><strong>Usuario:</strong> Toda persona que accede o utiliza la Plataforma.</li>
            <li><strong>Cliente:</strong> La empresa u organización que contrata los servicios de Vidana.</li>
            <li><strong>Servicio:</strong> La gestión de comedores corporativos, cafeterías y micro markets que Vidana provee.</li>
          </ul>

          <h2>2. Uso de la plataforma</h2>
          <p>La Plataforma está destinada a:</p>
          <ul>
            <li>Empleados de empresas clientes para registro de consumos y pedidos</li>
            <li>Personal operativo para la gestión diaria del comedor</li>
            <li>Administradores para la configuración y análisis del servicio</li>
          </ul>
          <p>
            El acceso a la Plataforma requiere credenciales proporcionadas por el administrador de su empresa. Usted es responsable de mantener la confidencialidad de su cuenta.
          </p>

          <h2>3. Propiedad intelectual</h2>
          <p>
            Todo el contenido de la Plataforma, incluyendo pero no limitado a: diseño, logotipos, textos, gráficos, software y código fuente, es propiedad exclusiva de Vidana y está protegido por las leyes de propiedad intelectual de México.
          </p>

          <h2>4. Obligaciones del usuario</h2>
          <p>Al utilizar la Plataforma, usted se compromete a:</p>
          <ul>
            <li>Proporcionar información veraz y actualizada</li>
            <li>No compartir sus credenciales de acceso con terceros</li>
            <li>No intentar acceder a áreas no autorizadas de la Plataforma</li>
            <li>No utilizar la Plataforma para fines ilícitos o no autorizados</li>
            <li>Respetar los derechos de propiedad intelectual</li>
          </ul>

          <h2>5. Servicios de alimentación</h2>
          <p>
            Los servicios de alimentación se rigen por el contrato comercial entre Vidana y la empresa Cliente. Los menús, horarios y precios pueden variar según el acuerdo específico con cada Cliente.
          </p>
          <p>
            Vidana se esfuerza por mantener estándares de calidad e higiene conforme a la normatividad mexicana aplicable (NOM-251-SSA1-2009 y regulaciones relacionadas).
          </p>

          <h2>6. Encuestas de satisfacción</h2>
          <p>
            Las encuestas de satisfacción son anónimas y voluntarias. Los resultados se utilizan exclusivamente para mejorar la calidad del servicio.
          </p>

          <h2>7. Portal de pedidos</h2>
          <p>
            El portal de pedidos permite a los empleados realizar pedidos de comida. Los pedidos están sujetos a disponibilidad, horarios de operación y las políticas específicas de cada comedor.
          </p>

          <h2>8. Limitación de responsabilidad</h2>
          <p>
            Vidana no será responsable por daños indirectos, incidentales o consecuentes derivados del uso de la Plataforma. La Plataforma se proporciona &ldquo;tal cual&rdquo; y &ldquo;según disponibilidad&rdquo;.
          </p>

          <h2>9. Modificaciones</h2>
          <p>
            Vidana se reserva el derecho de modificar estos Términos y Condiciones en cualquier momento. Los cambios entrarán en vigor al ser publicados en esta página. El uso continuado de la Plataforma después de cualquier modificación constituye la aceptación de los nuevos términos.
          </p>

          <h2>10. Ley aplicable y jurisdicción</h2>
          <p>
            Estos Términos se rigen por las leyes de los Estados Unidos Mexicanos. Para cualquier controversia, las partes se someten a la jurisdicción de los tribunales competentes de la Ciudad de México.
          </p>

          <h2>11. Contacto</h2>
          <p>
            Para cualquier duda sobre estos Términos y Condiciones:
          </p>
          <ul>
            <li>Correo: hola@vidana.com.mx</li>
            <li>Instagram: @vidana_mx</li>
          </ul>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t py-8">
        <div className="mx-auto max-w-3xl px-6 flex items-center justify-between text-xs text-muted-foreground">
          <p>© 2022–2026 Vidana. Todos los derechos reservados.</p>
          <Link href="/privacidad" className="hover:text-foreground">Aviso de Privacidad</Link>
        </div>
      </footer>
    </div>
  );
}
