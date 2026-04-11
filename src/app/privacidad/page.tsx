import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/logo';

export const metadata: Metadata = {
  title: 'Aviso de Privacidad | Vidana',
  description: 'Aviso de privacidad de Vidana. Conoce cómo recopilamos, usamos y protegemos tus datos personales.',
};

export default function PrivacidadPage() {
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
        <h1 className="text-3xl font-bold mb-2">Aviso de Privacidad</h1>
        <p className="text-sm text-muted-foreground mb-8">
          &Uacute;ltima actualizaci&oacute;n: abril 2026
        </p>

        <div className="prose prose-sm max-w-none space-y-6 text-muted-foreground [&_h2]:text-foreground [&_h2]:font-semibold [&_h2]:text-lg [&_h2]:mt-8 [&_h2]:mb-3 [&_h3]:text-foreground [&_h3]:font-medium [&_h3]:text-base [&_h3]:mt-6 [&_h3]:mb-2 [&_p]:leading-relaxed [&_ul]:ml-4 [&_ul]:list-disc [&_li]:mb-1">
          <p>
            En cumplimiento con la Ley Federal de Protecci&oacute;n de Datos Personales en Posesi&oacute;n de los Particulares (LFPDPPP), Vidana (en adelante &ldquo;Vidana&rdquo;, &ldquo;nosotros&rdquo;), con domicilio en Ciudad de M&eacute;xico, M&eacute;xico, hace de su conocimiento el presente Aviso de Privacidad.
          </p>

          <h2>1. Datos personales que recopilamos</h2>
          <p>Podemos recopilar los siguientes datos personales:</p>
          <ul>
            <li>Nombre completo</li>
            <li>Direcci&oacute;n de correo electr&oacute;nico</li>
            <li>N&uacute;mero telef&oacute;nico</li>
            <li>Nombre de la empresa</li>
            <li>Datos de uso del servicio (registros de comida, preferencias alimentarias)</li>
            <li>Informaci&oacute;n del dispositivo (para prevenci&oacute;n de duplicados en encuestas)</li>
          </ul>

          <h2>2. Finalidades del tratamiento</h2>
          <p>Los datos personales que recopilamos ser&aacute;n utilizados para:</p>
          <ul>
            <li>Proveer y administrar los servicios de comedor corporativo</li>
            <li>Registrar consumos y gestionar cuentas de empleados</li>
            <li>Procesar solicitudes de compra y facturaci&oacute;n</li>
            <li>Realizar encuestas de satisfacci&oacute;n (an&oacute;nimas)</li>
            <li>Enviar comunicaciones relacionadas con el servicio</li>
            <li>Mejorar la calidad de nuestros servicios y men&uacute;s</li>
            <li>Cumplir con obligaciones legales y fiscales</li>
          </ul>

          <h2>3. Transferencias de datos</h2>
          <p>
            Sus datos personales no ser&aacute;n transferidos a terceros sin su consentimiento, salvo en los casos previstos por la LFPDPPP y dem&aacute;s regulaciones aplicables.
          </p>
          <p>
            Utilizamos proveedores de servicios tecnol&oacute;gicos (Firebase/Google Cloud, Resend) para el almacenamiento y procesamiento de datos, los cuales cuentan con medidas de seguridad adecuadas.
          </p>

          <h2>4. Medidas de seguridad</h2>
          <p>
            Implementamos medidas de seguridad administrativas, t&eacute;cnicas y f&iacute;sicas para proteger sus datos personales, incluyendo:
          </p>
          <ul>
            <li>Cifrado de datos en tr&aacute;nsito y en reposo</li>
            <li>Control de acceso basado en roles</li>
            <li>Pol&iacute;ticas de seguridad de contenido (CSP)</li>
            <li>Autenticaci&oacute;n segura con proveedores verificados</li>
          </ul>

          <h2>5. Derechos ARCO</h2>
          <p>
            Usted tiene derecho a Acceder, Rectificar, Cancelar u Oponerse al tratamiento de sus datos personales (derechos ARCO). Para ejercer estos derechos, env&iacute;e una solicitud a:
          </p>
          <p className="font-medium text-foreground">
            hola@vidana.com.mx
          </p>
          <p>
            Su solicitud ser&aacute; atendida en un plazo m&aacute;ximo de 20 d&iacute;as h&aacute;biles.
          </p>

          <h2>6. Uso de cookies y tecnolog&iacute;as de rastreo</h2>
          <p>
            Nuestro sitio web utiliza cookies y tecnolog&iacute;as similares para:
          </p>
          <ul>
            <li>Mantener su sesi&oacute;n activa</li>
            <li>Recordar sus preferencias</li>
            <li>Analizar el uso del sitio (Google Analytics)</li>
          </ul>
          <p>
            Puede configurar su navegador para rechazar cookies, aunque esto podr&iacute;a afectar la funcionalidad del sitio.
          </p>

          <h2>7. Encuestas de satisfacci&oacute;n</h2>
          <p>
            Las encuestas de satisfacci&oacute;n son completamente an&oacute;nimas. No se vinculan respuestas con identidades de empleados. Se utiliza una huella digital del dispositivo &uacute;nicamente para prevenir respuestas duplicadas, sin identificar al usuario.
          </p>

          <h2>8. Cambios al aviso de privacidad</h2>
          <p>
            Nos reservamos el derecho de modificar este Aviso de Privacidad. Cualquier cambio ser&aacute; publicado en esta p&aacute;gina con la fecha de actualizaci&oacute;n correspondiente.
          </p>

          <h2>9. Contacto</h2>
          <p>
            Para cualquier duda o aclaraci&oacute;n sobre este Aviso de Privacidad, puede contactarnos en:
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
          <p>&copy; 2022&ndash;2026 Vidana. Todos los derechos reservados.</p>
          <Link href="/terminos" className="hover:text-foreground">T&eacute;rminos y Condiciones</Link>
        </div>
      </footer>
    </div>
  );
}
