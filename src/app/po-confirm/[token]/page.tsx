'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';

const DEFAULT_CONFIRM_URL =
  'https://us-central1-studio-2129569698-d805d.cloudfunctions.net/confirmPurchaseOrder';

type State =
  | { status: 'loading' }
  | { status: 'ok'; alreadyConfirmed?: boolean }
  | { status: 'error'; message: string };

export default function PoConfirmPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === 'string' ? params.token : '';
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    if (!token) {
      setState({ status: 'error', message: 'Enlace inválido.' });
      return;
    }

    const base =
      process.env.NEXT_PUBLIC_CONFIRM_FUNCTION_URL ?? DEFAULT_CONFIRM_URL;
    const url = `${base}?token=${encodeURIComponent(token)}`;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(url, { method: 'GET' });
        const text = await res.text();
        let data: { ok?: boolean; alreadyConfirmed?: boolean; reason?: string } = {};
        try {
          data = JSON.parse(text);
        } catch {
          // non-JSON error body
        }

        if (cancelled) return;

        if (res.ok && data.ok) {
          setState({ status: 'ok', alreadyConfirmed: !!data.alreadyConfirmed });
        } else if (res.status === 409 && data.reason) {
          setState({ status: 'error', message: data.reason });
        } else if (res.status === 401) {
          setState({
            status: 'error',
            message: 'El enlace es inválido o ha expirado.',
          });
        } else if (res.status === 404) {
          setState({ status: 'error', message: 'Orden de compra no encontrada.' });
        } else {
          setState({
            status: 'error',
            message: text || 'No pudimos confirmar la orden. Intenta de nuevo.',
          });
        }
      } catch (e) {
        if (cancelled) return;
        setState({
          status: 'error',
          message: 'Error de red. Revisa tu conexión e intenta de nuevo.',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardHeader className="flex flex-col items-center gap-3 pt-8">
          {state.status === 'loading' && (
            <Loader2 className="h-12 w-12 animate-spin text-muted-foreground" />
          )}
          {state.status === 'ok' && (
            <CheckCircle2 className="h-12 w-12 text-green-600" />
          )}
          {state.status === 'error' && (
            <XCircle className="h-12 w-12 text-destructive" />
          )}
          <h1 className="text-xl font-semibold text-center">
            {state.status === 'loading' && 'Confirmando orden…'}
            {state.status === 'ok' &&
              (state.alreadyConfirmed
                ? 'Orden ya confirmada'
                : '¡Orden confirmada!')}
            {state.status === 'error' && 'No pudimos confirmar'}
          </h1>
        </CardHeader>
        <CardContent className="text-center text-sm text-muted-foreground pb-8">
          {state.status === 'loading' && (
            <p>Validando el enlace de confirmación…</p>
          )}
          {state.status === 'ok' && !state.alreadyConfirmed && (
            <p>
              Gracias por confirmar la orden de compra. Hemos notificado al
              equipo de Vidana.
            </p>
          )}
          {state.status === 'ok' && state.alreadyConfirmed && (
            <p>Esta orden de compra ya había sido confirmada previamente.</p>
          )}
          {state.status === 'error' && <p>{state.message}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
