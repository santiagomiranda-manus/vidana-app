/**
 * Prospect schema + dedup helpers (subset of /src/lib used by the main app).
 *
 * Kept in-sync with the canonical types by hand. If you add a Prospect field
 * to the main app, mirror it here only if Andrés should be able to set it
 * via Claude Desktop. Otherwise the server-side fill-ins (createdAt etc.)
 * will overwrite anything the input provides.
 */

import { z } from 'zod';

// ─── Types ───────────────────────────────────────────────────────────────

export type ProspectStage =
  | 'cold'
  | 'contacted'
  | 'discovery'
  | 'proposal'
  | 'negotiation'
  | 'closed_won'
  | 'closed_lost';

export const ProspectInputSchema = z.object({
  companyName: z.string().min(2).max(120),
  city: z.string().min(2).max(80),
  state: z.string().max(80).optional(),
  industry: z.string().max(120).optional(),
  website: z.string().max(200).optional(),
  linkedinUrl: z.string().max(300).optional(),
  size: z.enum(['<50', '50-200', '200-1000', '1000+']).optional(),
  priority: z.enum(['alta', 'media', 'baja']).optional(),
  hasCanteen: z.enum(['yes', 'no', 'unknown']).optional(),
  competitor: z.string().max(120).optional(),
  contacts: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        role: z.string().max(120).optional(),
        email: z.string().email().max(200).optional(),
        phone: z.string().max(40).optional(),
      }),
    )
    .max(5)
    .optional(),
  notes: z.string().max(4000).optional(),
  /** Optional: pass false if Andrés is adding on behalf of someone else. Default true. */
  assignToMe: z.boolean().optional(),
  /** Optional: skip the "this looks like an existing prospect" dedup gate. */
  forceCreate: z.boolean().optional(),
});

export type ProspectInput = z.infer<typeof ProspectInputSchema>;

// ─── Normalizers ─────────────────────────────────────────────────────────

export function normalizeCompanyName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // combining diacritics
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeWebsite(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return undefined;
  return trimmed
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}

// ─── Levenshtein-based fuzzy match (mirrors /src/lib/prospect-dedup.ts) ──

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

export function similarityScore(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  const dist = levenshtein(a, b);
  const longer = Math.max(a.length, b.length);
  return 1 - dist / longer;
}

export const FUZZY_THRESHOLD = 0.85;
