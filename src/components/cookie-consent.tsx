'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';

const COOKIE_KEY = 'vidana_cookie_consent';

export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Only show if user hasn't made a choice yet
    const consent = localStorage.getItem(COOKIE_KEY);
    if (!consent) {
      // Delay slightly so it doesn't flash on first paint
      const timer = setTimeout(() => setVisible(true), 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleAccept = () => {
    localStorage.setItem(COOKIE_KEY, 'accepted');
    setVisible(false);
  };

  const handleDecline = () => {
    localStorage.setItem(COOKIE_KEY, 'declined');
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-[100] p-4 animate-in slide-in-from-bottom duration-500">
      <div className="mx-auto max-w-xl rounded-2xl border bg-card shadow-xl p-5">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-sm font-medium">Uso de cookies</p>
            <p className="text-xs text-muted-foreground mt-1">
              Utilizamos cookies para mejorar tu experiencia y analizar el uso del sitio.
              Consulta nuestro{' '}
              <Link href="/privacidad" className="underline hover:text-primary">
                Aviso de Privacidad
              </Link>{' '}
              para m&aacute;s informaci&oacute;n.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDecline}
            aria-label="Cerrar aviso de cookies"
            className="text-muted-foreground hover:text-foreground shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex gap-2 mt-3">
          <Button size="sm" variant="outline" onClick={handleDecline} className="text-xs">
            Rechazar
          </Button>
          <Button size="sm" onClick={handleAccept} className="text-xs">
            Aceptar
          </Button>
        </div>
      </div>
    </div>
  );
}
