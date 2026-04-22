import { Badge } from '@/components/ui/badge';
import type { PurchaseOrder } from '@/lib/types';

export type CanonicalStatus = 'draft' | 'sent' | 'confirmed' | 'received' | 'paid' | 'cancelled';

export function canonicalStatus(status: PurchaseOrder['status']): CanonicalStatus {
  switch (status) {
    case 'borrador': return 'draft';
    case 'enviado':  return 'sent';
    case 'recibido': return 'received';
    case 'draft':
    case 'sent':
    case 'confirmed':
    case 'received':
    case 'paid':
    case 'cancelled':
      return status;
    default:
      return 'draft';
  }
}

export function statusLabel(s: CanonicalStatus): string {
  switch (s) {
    case 'draft':     return 'Borrador';
    case 'sent':      return 'Enviada';
    case 'confirmed': return 'Confirmada';
    case 'received':  return 'Recibida';
    case 'paid':      return 'Pagada';
    case 'cancelled': return 'Cancelada';
  }
}

export function statusBadge(s: CanonicalStatus): JSX.Element {
  switch (s) {
    case 'draft':
      return <Badge variant="secondary">{statusLabel(s)}</Badge>;
    case 'sent':
      return <Badge variant="default">{statusLabel(s)}</Badge>;
    case 'confirmed':
      return (
        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800">
          {statusLabel(s)}
        </Badge>
      );
    case 'received':
      return (
        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
          {statusLabel(s)}
        </Badge>
      );
    case 'paid':
      return (
        <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100 dark:bg-green-950 dark:text-green-300 dark:border-green-800">
          ✓ Pagada
        </Badge>
      );
    case 'cancelled':
      return <Badge variant="outline" className="text-muted-foreground">{statusLabel(s)}</Badge>;
  }
}
