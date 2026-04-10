import type { SurveyQuestion, SurveyResponse, SurveyQuestionType } from '@/lib/types';

export interface ScoresByType {
  starAvg: number | null;
  emojiAvg: number | null;
  npsScore: number | null;
  starCount: number;
  emojiCount: number;
  npsCount: number;
  totalResponses: number;
}

export function computeScoresByType(
  questions: SurveyQuestion[],
  responses: SurveyResponse[]
): ScoresByType {
  const typeMap = new Map<string, SurveyQuestionType>();
  for (const q of questions) {
    typeMap.set(q.id, q.type);
  }

  const starValues: number[] = [];
  const emojiValues: number[] = [];
  const npsValues: number[] = [];

  for (const response of responses) {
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
      ? starValues.reduce((sum, v) => sum + v, 0) / starValues.length
      : null;

  const emojiAvg =
    emojiValues.length > 0
      ? emojiValues.reduce((sum, v) => sum + v, 0) / emojiValues.length
      : null;

  let npsScore: number | null = null;
  if (npsValues.length > 0) {
    const promoters = npsValues.filter((v) => v >= 9).length;
    const detractors = npsValues.filter((v) => v <= 6).length;
    npsScore = ((promoters - detractors) / npsValues.length) * 100;
  }

  return {
    starAvg,
    emojiAvg,
    npsScore,
    starCount: starValues.length,
    emojiCount: emojiValues.length,
    npsCount: npsValues.length,
    totalResponses: responses.length,
  };
}

export function computeAverageRating(
  questions: SurveyQuestion[],
  responses: SurveyResponse[]
): number {
  const typeMap = new Map<string, SurveyQuestionType>();
  for (const q of questions) {
    typeMap.set(q.id, q.type);
  }

  const values: number[] = [];

  for (const response of responses) {
    for (const [questionId, answer] of Object.entries(response.answers)) {
      const qType = typeMap.get(questionId);
      if (typeof answer !== 'number') continue;
      if (qType === 'star' || qType === 'emoji') {
        values.push(answer);
      }
    }
  }

  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function formatNpsScore(score: number | null): string {
  if (score === null) return '—';
  const rounded = Math.round(score);
  if (rounded > 0) return `+${rounded}`;
  if (rounded < 0) return `\u2212${Math.abs(rounded)}`;
  return '0';
}
