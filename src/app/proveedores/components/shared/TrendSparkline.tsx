'use client';

import { useMemo } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import type { SupplierPrice } from '@/lib/types';

interface TrendSparklineProps {
  prices: SupplierPrice[];
}

function formatCurrency(n: number): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
  }).format(n);
}

function safeParse(iso: string): Date {
  try {
    return parseISO(iso);
  } catch {
    return new Date(iso);
  }
}

export function TrendSparkline({ prices }: TrendSparklineProps) {
  const data = useMemo(() => {
    return [...prices]
      .sort(
        (a, b) =>
          safeParse(a.enteredAt).getTime() - safeParse(b.enteredAt).getTime(),
      )
      .map((p) => ({
        t: safeParse(p.enteredAt).getTime(),
        price: p.pricePerUnit,
        supplier: p.supplierName,
      }));
  }, [prices]);

  if (data.length < 2) return null;

  return (
    <div style={{ width: '100%', height: 110 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
        >
          <XAxis
            dataKey="t"
            type="number"
            domain={['dataMin', 'dataMax']}
            tickFormatter={(v) =>
              format(new Date(v), 'd MMM', { locale: es })
            }
            tick={{ fontSize: 10 }}
            stroke="hsl(var(--muted-foreground))"
            minTickGap={20}
          />
          <YAxis
            tickFormatter={(v) => `$${Math.round(Number(v))}`}
            tick={{ fontSize: 10 }}
            stroke="hsl(var(--muted-foreground))"
            width={44}
          />
          <Tooltip
            labelFormatter={(v) =>
              format(new Date(Number(v)), "d MMM yyyy", { locale: es })
            }
            formatter={(value: number | string) => [
              formatCurrency(Number(value)),
              'Precio',
            ]}
            contentStyle={{
              fontSize: 12,
              borderRadius: 6,
              border: '1px solid hsl(var(--border))',
              background: 'hsl(var(--popover))',
              color: 'hsl(var(--popover-foreground))',
            }}
          />
          <Line
            type="monotone"
            dataKey="price"
            stroke="hsl(var(--primary))"
            strokeWidth={2}
            dot={{ r: 2 }}
            activeDot={{ r: 4 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
