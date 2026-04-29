// Email template placeholder rendering.
//
// Templates use `{{key}}` style placeholders (e.g. `{{companyName}}`).
// Available keys are derived from a Prospect:
//
//   companyName, firstName, contactName, contactRole, contactEmail,
//   city, state, industry, website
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

export function resolvePlaceholders(prospect: Prospect): ResolvedPlaceholders {
  const c = prospect.contacts?.[0];
  const firstName = c?.name?.split(' ')[0];
  const out: ResolvedPlaceholders = {};
  if (prospect.companyName) out.companyName = prospect.companyName;
  if (firstName) out.firstName = firstName;
  if (c?.name) out.contactName = c.name;
  if (c?.role) out.contactRole = c.role;
  if (c?.email) out.contactEmail = c.email;
  if (prospect.location?.city) out.city = prospect.location.city;
  if (prospect.location?.state) out.state = prospect.location.state;
  if (prospect.industry) out.industry = prospect.industry;
  if (prospect.website) out.website = prospect.website;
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
  { key: 'companyName',   help: 'Nombre de la empresa' },
  { key: 'firstName',     help: 'Primer nombre del contacto principal' },
  { key: 'contactName',   help: 'Nombre completo del contacto principal' },
  { key: 'contactRole',   help: 'Cargo del contacto principal' },
  { key: 'contactEmail',  help: 'Email del contacto principal' },
  { key: 'city',          help: 'Ciudad del prospecto' },
  { key: 'state',         help: 'Estado del prospecto' },
  { key: 'industry',      help: 'Industria del prospecto' },
  { key: 'website',       help: 'Sitio web del prospecto' },
];
