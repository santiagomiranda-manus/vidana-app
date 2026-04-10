'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Star, MessageSquare, ClipboardList, TrendingUp, AlertTriangle } from 'lucide-react';
import { startOfMonth } from 'date-fns';

import { KpiCard } from '@/components/ui/kpi-card';
import { SectionLabel } from '@/components/ui/section-label';
import { EmptyState } from '@/components/ui/empty-state';
import { StaggerChildren, StaggerItem } from '@/components/ui/stagger-children';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { Survey, Company, SurveyResponse } from '@/lib/types';
import { computeScoresByType, computeAverageRating, formatNpsScore } from '@/lib/survey-score-utils';
import { DateRangeFilter } from './DateRangeFilter';

// ─── Types ───────────────────────────────────────────────────────────────────

interface OverviewTabProps {
  surveys: Survey[];
  companies: Company[];
  responses: Map<string, SurveyResponse[]>; // keyed by surveyId
  employeeCounts?: Map<string, number>; // companyId → employee count (optional)
}

// ─── Component ───────────────────────────────────────────────────────────────

export function OverviewTab({ surveys, companies, responses, employeeCounts }: OverviewTabProps) {
  const router = useRouter();
  const [dateRange, setDateRange] = useState<{ from: Date; to: Date } | null>(null);

  const activeSurveys = useMemo(
    () => surveys.filter((s) => s.status === 'active'),
    [surveys],
  );

  // Flatten all responses from active surveys, filtered by date range
  const filteredResponses = useMemo(() => {
    const all: { response: SurveyResponse; survey: Survey }[] = [];
    for (const survey of activeSurveys) {
      const list = responses.get(survey.id!) ?? [];
      for (const r of list) {
        if (dateRange) {
          const t = new Date(r.submittedAt).getTime();
          if (t < dateRange.from.getTime() || t > dateRange.to.getTime() + 86400000) continue;
        }
        all.push({ response: r, survey });
      }
    }
    return all;
  }, [activeSurveys, responses, dateRange]);

  // Responses submitted this month (unaffected by date filter)
  const thisMonthResponseCount = useMemo(() => {
    const monthStart = startOfMonth(new Date()).getTime();
    let count = 0;
    for (const list of responses.values()) {
      for (const r of list) {
        if (new Date(r.submittedAt).getTime() >= monthStart) count++;
      }
    }
    return count;
  }, [responses]);

  // Aggregate scores by type across all active surveys
  const allQuestions = useMemo(() => activeSurveys.flatMap(s => s.questions), [activeSurveys]);
  const allFilteredResponses = useMemo(() => filteredResponses.map(fr => fr.response), [filteredResponses]);
  const globalScores = useMemo(
    () => computeScoresByType(allQuestions, allFilteredResponses),
    [allQuestions, allFilteredResponses],
  );

  // Network-wide average (star + emoji only, for benchmarking)
  const networkAverage = useMemo(
    () => computeAverageRating(allQuestions, allFilteredResponses),
    [allQuestions, allFilteredResponses],
  );

  // Per-company aggregation
  const companyScores = useMemo(() => {
    const companyMap = new Map(companies.map((c) => [c.id, c]));
    const grouped = new Map<string, { responses: SurveyResponse[]; surveys: Survey[] }>();

    for (const { response, survey } of filteredResponses) {
      const existing = grouped.get(survey.companyId) ?? { responses: [], surveys: [] };
      existing.responses.push(response);
      if (!existing.surveys.some(s => s.id === survey.id)) existing.surveys.push(survey);
      grouped.set(survey.companyId, existing);
    }

    const result: {
      company: Company;
      score: number;
      npsScore: number | null;
      responseCount: number;
      surveyId: string;
      employeeCount?: number;
    }[] = [];

    for (const [companyId, data] of grouped) {
      const company = companyMap.get(companyId);
      if (!company) continue;
      const questions = data.surveys.flatMap(s => s.questions);
      const score = computeAverageRating(questions, data.responses);
      const scores = computeScoresByType(questions, data.responses);
      const firstSurvey = data.surveys[0];

      result.push({
        company,
        score,
        npsScore: scores.npsScore,
        responseCount: data.responses.length,
        surveyId: firstSurvey.id!,
        employeeCount: employeeCounts?.get(companyId),
      });
    }

    return result.sort((a, b) => b.score - a.score);
  }, [filteredResponses, companies, employeeCounts]);

  // Companies with low scores
  const lowScoreCompanies = companyScores.filter(c => c.score > 0 && c.score < 3.0);

  // ─── Empty state ─────────────────────────────────────────────────────────

  if (activeSurveys.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="No hay encuestas activas."
        description="Crea una encuesta para ver resultados aquí."
      />
    );
  }

  // ─── Render ──────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Date range filter */}
      <div className="mb-5">
        <DateRangeFilter value={dateRange} onChange={setDateRange} />
      </div>

      {/* Alerts for low scores */}
      {lowScoreCompanies.length > 0 && (
        <div className="mb-5 space-y-2">
          {lowScoreCompanies.map(c => (
            <Alert key={c.company.id} variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                <span className="font-medium">{c.company.name}</span> tiene un promedio de{' '}
                <span className="font-bold">{c.score.toFixed(1)}</span> — se recomienda revisión.
              </AlertDescription>
            </Alert>
          ))}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {globalScores.starAvg !== null && (
          <KpiCard
            label="Promedio Estrellas"
            value={`${globalScores.starAvg.toFixed(1)} / 5`}
            icon={<Star size={16} />}
            variant="default"
          />
        )}
        {globalScores.emojiAvg !== null && (
          <KpiCard
            label="Promedio Emojis"
            value={`${globalScores.emojiAvg.toFixed(1)} / 5`}
            icon={<span className="text-sm">😊</span>}
            variant="default"
          />
        )}
        {globalScores.npsScore !== null && (
          <KpiCard
            label="NPS Score"
            value={formatNpsScore(globalScores.npsScore)}
            icon={<TrendingUp size={16} />}
            variant={globalScores.npsScore >= 50 ? 'success' : globalScores.npsScore >= 0 ? 'default' : 'destructive'}
          />
        )}
        <KpiCard
          label="Respuestas (mes)"
          value={thisMonthResponseCount}
          icon={<MessageSquare size={16} />}
          variant="success"
        />
        <KpiCard
          label="Encuestas Activas"
          value={activeSurveys.length}
          icon={<ClipboardList size={16} />}
          variant="default"
        />
      </div>

      {/* Company Score Cards */}
      <SectionLabel className="mb-5 mt-8">Satisfacción por Cocina</SectionLabel>

      <StaggerChildren className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {companyScores.map(({ company, score, npsScore, responseCount, surveyId, employeeCount }) => {
          const delta = networkAverage > 0 ? score - networkAverage : 0;
          return (
            <StaggerItem key={company.id}>
              <div
                className="rounded-xl border bg-card shadow-card hover:shadow-card-hover transition-all duration-200 p-5 cursor-pointer"
                onClick={() => router.push(`/satisfaccion/encuestas/${surveyId}`)}
              >
                <div className="flex items-start justify-between">
                  <p className="font-medium">{company.name}</p>
                  {score > 0 && score < 3.0 && (
                    <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
                  )}
                </div>

                <div className="flex items-center gap-2 mt-2">
                  <span className="text-2xl font-mono">{score > 0 ? score.toFixed(1) : '—'} / 5</span>
                  <span
                    className={`inline-block h-2.5 w-2.5 rounded-full ${
                      score >= 4
                        ? 'bg-green-500'
                        : score >= 3
                          ? 'bg-amber-500'
                          : score > 0
                            ? 'bg-red-500'
                            : 'bg-muted'
                    }`}
                  />
                  {/* Benchmark delta */}
                  {networkAverage > 0 && score > 0 && (
                    <span className={`text-xs font-medium ${delta >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {delta >= 0 ? '+' : ''}{delta.toFixed(1)} vs red
                    </span>
                  )}
                </div>

                {npsScore !== null && (
                  <p className="text-xs text-muted-foreground mt-1">
                    NPS: <span className="font-mono font-medium">{formatNpsScore(npsScore)}</span>
                  </p>
                )}

                <p className="text-sm text-muted-foreground mt-1">
                  {responseCount} {responseCount === 1 ? 'respuesta' : 'respuestas'}
                  {employeeCount && (
                    <span className="text-xs ml-1">
                      ({Math.round((responseCount / employeeCount) * 100)}% de {employeeCount})
                    </span>
                  )}
                </p>
              </div>
            </StaggerItem>
          );
        })}
      </StaggerChildren>
    </div>
  );
}
