import type { PurchaseRequestStatus } from '@/lib/types';

/** Returns the next status in the approval chain */
export function getNextStatus(current: PurchaseRequestStatus): PurchaseRequestStatus | null {
  const chain: PurchaseRequestStatus[] = [
    'borrador',
    'pendiente_coo',
    'pendiente_finanzas',
    'pendiente_ceo',
    'pendiente_accionistas',
    'aprobado',
  ];
  const idx = chain.indexOf(current);
  return idx >= 0 && idx < chain.length - 1 ? chain[idx + 1] : null;
}

/** Returns the previous status — used when determining who to notify on rejection */
export function getPreviousStatus(current: PurchaseRequestStatus): PurchaseRequestStatus | null {
  const chain: PurchaseRequestStatus[] = [
    'borrador',
    'pendiente_coo',
    'pendiente_finanzas',
    'pendiente_ceo',
    'pendiente_accionistas',
    'aprobado',
  ];
  const idx = chain.indexOf(current);
  return idx > 0 ? chain[idx - 1] : null;
}

/** Human-readable Spanish label for each status */
export function getStatusLabel(status: PurchaseRequestStatus): string {
  const labels: Record<PurchaseRequestStatus, string> = {
    borrador: 'Borrador',
    pendiente_coo: 'Esperando COO',
    pendiente_finanzas: 'Esperando Finanzas',
    pendiente_ceo: 'Esperando CEO',
    pendiente_accionistas: 'Esperando Accionistas',
    aprobado: 'Aprobado',
    rechazado: 'Rechazado',
    cancelado: 'Cancelado',
    pagado: 'Pagado',
  };
  return labels[status] ?? status;
}

/** Tailwind color classes for badge styling per status */
export function getStatusColors(status: PurchaseRequestStatus): {
  dot: string;
  text: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'borrador':
      return { dot: 'bg-slate-400', text: 'text-slate-600', bg: 'bg-slate-50', border: 'border-slate-200' };
    case 'pendiente_coo':
      return { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' };
    case 'pendiente_finanzas':
      return { dot: 'bg-blue-500', text: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' };
    case 'pendiente_ceo':
      return { dot: 'bg-purple-500', text: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200' };
    case 'pendiente_accionistas':
      return { dot: 'bg-teal-500', text: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200' };
    case 'aprobado':
      return { dot: 'bg-green-500', text: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200' };
    case 'rechazado':
      return { dot: 'bg-red-500', text: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200' };
    case 'cancelado':
      return { dot: 'bg-slate-300', text: 'text-slate-500', bg: 'bg-slate-50', border: 'border-slate-100' };
    case 'pagado':
      return { dot: 'bg-green-500', text: 'text-green-700', bg: 'bg-green-100', border: 'border-green-200' };
  }
}

/** Which step number (1-based) out of 4 a status represents for "paso N de 4" label */
export function getApprovalStep(status: PurchaseRequestStatus): { step: number; total: number } | null {
  const steps: Partial<Record<PurchaseRequestStatus, number>> = {
    pendiente_coo: 1,
    pendiente_finanzas: 2,
    pendiente_ceo: 3,
    pendiente_accionistas: 4,
  };
  const step = steps[status];
  return step !== undefined ? { step, total: 4 } : null;
}

/** Format a number as MXN currency string */
export function formatMXN(amount: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(amount);
}

/** Category labels in Spanish */
export const CATEGORY_LABELS: Record<string, string> = {
  insumos: 'Insumos',
  equipo: 'Equipo',
  servicios: 'Servicios',
  mantenimiento: 'Mantenimiento',
  otro: 'Otro',
};
