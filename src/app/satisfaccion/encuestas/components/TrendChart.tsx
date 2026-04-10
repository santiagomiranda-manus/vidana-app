'use client';

import { useState, useMemo } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import type { SurveyQuestion, SurveyResponse, SurveyQuestionType } from '@/lib/types';
import { format, startOfWeek, startOfMonth, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';

interface TrendChartProps {
  questions: SurveyQuestion[];
  responses: SurveyResponse[];
  groupBy?: 'week' | 'month';
}

interface DataPoint {
  label: string;
  timestamp: number;
  starAvg: number | null;
  emojiAvg: number | null;
  npsScore: number | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-sm shadow-md">
      <p className="mb-1 font-medium">{label}</p>
      {payload.map((entry: any) => (
        <p key={entry.dataKey} style={{ color: entry.color }}>
          {entry.name}:{' '}
          {entry.dataKey === 'npsScore'
            ? `${entry.value > 0 ? '+' : ''}${Math.round(entry.value)}`
            : entry.value?.toFixed(2)}
        </p>
      ))}
    </div>
  );
}

export function TrendChart({ questions, responses, groupBy: initialGroupBy = 'week' }: TrendChartProps) {
  const [groupBy, setGroupBy] = useState<'week' | 'month'>(initialGroupBy);

  const typeMap = useMemo(() => {
    const map = new Map<string, SurveyQuestionType>();
    for (const q of questions) {
      map.set(q.id, q.type);
    }
    return map;
  }, [questions]);

  const data = useMemo<DataPoint[]>(() => {
    const groups = new Map<string, { timestamp: number; responses: SurveyResponse[] }>();

    for (const r of responses) {
      const date = parseISO(r.submittedAt);
      let periodStart: Date;
      let label: string;

      if (groupBy === 'week') {
        periodStart = startOfWeek(date, { weekStartsOn: 1 });
        label = format(periodStart, 'd MMM', { locale: es });
      } else {
        periodStart = startOfMonth(date);
        label = format(periodStart, 'MMM yyyy', { locale: es });
      }

      const key = periodStart.toISOString();
      if (!groups.has(key)) {
        groups.set(key, { timestamp: periodStart.getTime(), responses: [] });
      }
      groups.get(key)!.responses.push(r);
    }

    const points: DataPoint[] = [];

    for (const [, group] of groups) {
      const starValues: number[] = [];
      const emojiValues: number[] = [];
      const npsValues: number[] = [];

      for (const response of group.responses) {
        for (const [questionId, answer] of Object.entries(response.answers)) {
          const qType = typeMap.get(questionId);
          if (qType === undefined || typeof answer !== 'number') continue;

          switch (qType) {
            case 'star':
              starValues.push(answer);
              break;
            case 'emoji':
              emojiValues.push(answer);
              break;
            case 'nps':
              npsValues.push(answer);
              break;
          }
        }
      }

      const starAvg =
        starValues.length > 0
          ? starValues.reduce((s, v) => s + v, 0) / starValues.length
          : null;

      const emojiAvg =
        emojiValues.length > 0
          ? emojiValues.reduce((s, v) => s + v, 0) / emojiValues.length
          : null;

      let npsScore: number | null = null;
      if (npsValues.length > 0) {
        const promoters = npsValues.filter((v) => v >= 9).length;
        const detractors = npsValues.filter((v) => v <= 6).length;
        npsScore = ((promoters - detractors) / npsValues.length) * 100;
      }

      // Re-derive label from timestamp for sorting
      const periodDate = new Date(group.timestamp);
      const label =
        groupBy === 'week'
          ? format(periodDate, 'd MMM', { locale: es })
          : format(periodDate, 'MMM yyyy', { locale: es });

      points.push({ label, timestamp: group.timestamp, starAvg, emojiAvg, npsScore });
    }

    points.sort((a, b) => a.timestamp - b.timestamp);
    return points;
  }, [responses, questions, groupBy, typeMap]);

  const hasStar = data.some((d) => d.starAvg !== null);
  const hasEmoji = data.some((d) => d.emojiAvg !== null);
  const hasNps = data.some((d) => d.npsScore !== null);

  return (
    <div className="rounded-xl border bg-card shadow-card p-4">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-base font-semibold">Tendencia de Satisfacci&oacute;n</h3>
        <div className="flex rounded-lg border bg-muted p-0.5 text-xs">
          <button
            onClick={() => setGroupBy('week')}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              groupBy === 'week'
                ? 'bg-background font-medium text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Semanal
          </button>
          <button
            onClick={() => setGroupBy('month')}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              groupBy === 'month'
                ? 'bg-background font-medium text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Mensual
          </button>
        </div>
      </div>

      {data.length < 2 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Se necesitan al menos 2 periodos de datos para mostrar tendencias.
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={data} margin={{ top: 5, right: hasNps ? 10 : 20, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
            <YAxis
              yAxisId="left"
              domain={[0, 5]}
              tick={{ fontSize: 11 }}
              width={30}
            />
            {hasNps && (
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={[-100, 100]}
                tick={{ fontSize: 11 }}
                width={40}
              />
            )}
            <Tooltip content={<CustomTooltip />} />
            <Legend verticalAlign="bottom" />
            {hasStar && (
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="starAvg"
                name="Estrellas"
                stroke="hsl(224, 76%, 48%)"
                strokeWidth={2}
                dot={{ r: 4 }}
                connectNulls
              />
            )}
            {hasEmoji && (
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="emojiAvg"
                name="Emoji"
                stroke="hsl(262, 83%, 58%)"
                strokeWidth={2}
                dot={{ r: 4 }}
                connectNulls
              />
            )}
            {hasNps && (
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="npsScore"
                name="NPS"
                stroke="hsl(142, 76%, 36%)"
                strokeWidth={2}
                dot={{ r: 4 }}
                connectNulls
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
