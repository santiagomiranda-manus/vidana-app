'use client';

import { formatMXN } from '@/lib/procurement';

interface BudgetSummaryProps {
  approvedThisMonth: number;
  committed: number;          // sum of all pending POs (not yet approved)
  monthlyBudget: number | null;
}

export function BudgetSummary({ approvedThisMonth, committed, monthlyBudget }: BudgetSummaryProps) {
  const available = monthlyBudget != null ? monthlyBudget - approvedThisMonth - committed : null;
  const burnPct = monthlyBudget != null ? Math.min(100, Math.round(((approvedThisMonth + committed) / monthlyBudget) * 100)) : null;

  return (
    <div className="space-y-3 mb-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-green-50 border border-green-200 rounded-xl p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Aprobado este mes</p>
          <p className="text-xl font-bold text-green-700">{formatMXN(approvedThisMonth)}</p>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Comprometido</p>
          <p className="text-xl font-bold text-amber-700">{formatMXN(committed)}</p>
        </div>
        {monthlyBudget != null && (
          <>
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Presupuesto mensual</p>
              <p className="text-xl font-bold text-blue-700">{formatMXN(monthlyBudget)}</p>
            </div>
            <div className="bg-card border rounded-xl p-4">
              <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Disponible</p>
              <p className={`text-xl font-bold ${(available ?? 0) < 0 ? 'text-destructive' : ''}`}>
                {formatMXN(available ?? 0)}
              </p>
            </div>
          </>
        )}
      </div>
      {burnPct != null && (
        <div>
          <div className="flex justify-between text-xs text-muted-foreground mb-1">
            <span>Uso del presupuesto mensual</span>
            <span>{burnPct}%</span>
          </div>
          <div className="h-2 bg-muted rounded-full overflow-hidden">
            <div
              className={`h-2 rounded-full transition-all ${burnPct > 90 ? 'bg-destructive' : burnPct > 70 ? 'bg-amber-500' : 'bg-green-500'}`}
              style={{ width: `${burnPct}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
