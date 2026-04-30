// Email template placeholder rendering.
//
// Templates use `{{key}}` style placeholders (e.g. `{{companyName}}`).
// Available keys are derived from a Prospect:
//
//   companyName, firstName, contactName, contactRole, contactEmail,
//   city, state, industry, website,
//   competitor, aiSummary, priority, size
//
// extractPlaceholders(text)        → list of unique placeholder keys found
// resolvePlaceholders(prospect)    → map of available keys → values
// renderTemplate(text, resolved)   → text with placeholders replaced
// findUnresolved(text, resolved)   → keys present in template but unset
//
// Pure functions — no Firestore, no React. Same module is used by the
// editor (placeholder hint chip) and the compose flow.

import type { Prospect } from './types';

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

export function extractPlaceholders(text: string): string[] {
  const out = new Set<string>();
  let match: RegExpExecArray | null;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((match = PLACEHOLDER_RE.exec(text)) !== null) {
    out.add(match[1]);
  }
  return Array.from(out);
}

export interface ResolvedPlaceholders {
  [key: string]: string;
}

const SIZE_LABEL: Record<string, string> = {
  '<50':      'menos de 50 empleados',
  '50-200':   '50–200 empleados',
  '200-1000': '200–1,000 empleados',
  '1000+':    'más de 1,000 empleados',
};

const PRIORITY_LABEL: Record<string, string> = {
  alta:  'alta',
  media: 'media',
  baja:  'baja',
};

export function resolvePlaceholders(prospect: Prospect): ResolvedPlaceholders {
  const c = prospect.contacts?.[0];
  const firstName = c?.name?.split(' ')[0];
  const out: ResolvedPlaceholders = {};

  // ── Basic fields ──────────────────────────────────────────────────────────
  if (prospect.companyName) out.companyName = prospect.companyName;
  if (firstName) out.firstName = firstName;
  if (c?.name) out.contactName = c.name;
  if (c?.role) out.contactRole = c.role;
  if (c?.email) out.contactEmail = c.email;
  if (prospect.location?.city) out.city = prospect.location.city;
  if (prospect.location?.state) out.state = prospect.location.state;
  if (prospect.industry) out.industry = prospect.industry;
  if (prospect.website) out.website = prospect.website;

  // ── Enriched / strategy fields (new) ─────────────────────────────────────
  if (prospect.competitor) out.competitor = prospect.competitor;
  if (prospect.priority) out.priority = PRIORITY_LABEL[prospect.priority] ?? prospect.priority;
  if (prospect.size) out.size = SIZE_LABEL[prospect.size] ?? prospect.size;

  // AI research summary: take the first 2 sentences of the markdown summary
  // so it can be used as a brief "I know about you" hook in cold emails.
  if (prospect.research?.summary) {
    const sentences = prospect.research.summary
      .replace(/#+\s[^\n]+\n?/g, '') // strip markdown headings
      .replace(/\*\*/g, '')           // strip bold markers
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
    out.aiSummary = sentences.slice(0, 2).join(' ').trim();
  }

  return out;
}

export function renderTemplate(text: string, resolved: ResolvedPlaceholders): string {
  return text.replace(PLACEHOLDER_RE, (full, key: string) => {
    return resolved[key] ?? full; // keep `{{unresolved}}` so the operator notices
  });
}

export function findUnresolved(text: string, resolved: ResolvedPlaceholders): string[] {
  return extractPlaceholders(text).filter((k) => !(k in resolved));
}

export const AVAILABLE_PLACEHOLDERS: { key: string; help: string }[] = [
  // ── Contact & company basics ─────────────────────────────────────────────
  { key: 'companyName',   help: 'Nombre de la empresa' },
  { key: 'firstName',     help: 'Primer nombre del contacto principal' },
  { key: 'contactName',   help: 'Nombre completo del contacto principal' },
  { key: 'contactRole',   help: 'Cargo del contacto principal' },
  { key: 'contactEmail',  help: 'Email del contacto principal' },
  { key: 'city',          help: 'Ciudad del prospecto' },
  { key: 'state',         help: 'Estado del prospecto' },
  { key: 'industry',      help: 'Industria del prospecto' },
  { key: 'website',       help: 'Sitio web del prospecto' },
  // ── Strategy & enrichment (new) ──────────────────────────────────────────
  { key: 'competitor',    help: 'Proveedor actual conocido (Sodexo, Aramark, etc.)' },
  { key: 'aiSummary',     help: 'Resumen breve generado por IA (primeras 2 oraciones)' },
  { key: 'priority',      help: 'Prioridad asignada al prospecto (alta / media / baja)' },
  { key: 'size',          help: 'Tamaño estimado de la empresa (rango de empleados)' },
];
