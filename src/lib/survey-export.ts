import type { Survey, SurveyResponse } from '@/lib/types';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

function escapeCSVField(value: string): string {
  if (
    value.includes(',') ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function generateSurveyCSV(survey: Survey, responses: SurveyResponse[]): string {
  const questions = survey.questions;

  // Header row
  const headers = ['Fecha', ...questions.map((q) => escapeCSVField(q.text))];
  const rows: string[] = [headers.join(',')];

  for (const response of responses) {
    const date = format(new Date(response.submittedAt), 'dd/MM/yyyy HH:mm', {
      locale: es,
    });

    const values = questions.map((q) => {
      const answer = response.answers[q.id];

      if (answer === undefined || answer === null) return '';

      if (Array.isArray(answer)) {
        return escapeCSVField(answer.join('; '));
      }

      if (typeof answer === 'number') {
        return String(answer);
      }

      return escapeCSVField(String(answer));
    });

    rows.push([escapeCSVField(date), ...values].join(','));
  }

  return rows.join('\n');
}

export function downloadCSV(csv: string, filename: string): void {
  const bom = '\uFEFF';
  const blob = new Blob([bom + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
