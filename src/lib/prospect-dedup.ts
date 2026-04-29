// Shared prospect deduplication logic.
//
// Used by:
// - The web "Add prospect" modal (uses the Firestore web SDK fetcher)
// - scripts/research-prospect.ts (uses the Admin SDK fetcher)
//
// Pure normalization + similarity logic lives here. SDK-specific fetchers
// are injected by the caller so the same scoring rules run in both.

import type { Prospect } from './types';

/** Lowercase, NFD-strip accents, collapse whitespace, trim. */
export function normalizeCompanyName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lowercase, strip protocol + www. + trailing slash. Returns undefined if no input. */
export function normalizeWebsite(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return undefined;
  return trimmed
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}

/**
 * Levenshtein distance — small, allocates O(b.length) ints.
 * Adequate for the prospect scale we're operating at (<5k rows for years).
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,        // insertion
        prev[j] + 1,            // deletion
        prev[j - 1] + cost,     // substitution
      );
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

/** 1.0 = identical, 0.0 = totally different. */
export function nameSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const max = Math.max(a.length, b.length);
  if (!max) return 1;
  return 1 - levenshtein(a, b) / max;
}

export interface DedupCandidate {
  prospect: Prospect;
  reason: 'exact_name' | 'exact_website' | 'similar_name';
  similarity: number; // 1.0 for exact, [0,1] for fuzzy
}

export interface DedupQuery {
  nameNormalized: string;
  websiteNormalized?: string;
}

/**
 * Returns up to top-3 candidate duplicates for a new prospect.
 *
 * Strategy:
 * - Exact `companyNameNormalized` match → 1.0 similarity, reason 'exact_name'
 * - Exact `websiteNormalized` match     → 1.0 similarity, reason 'exact_website'
 *   (independent of name; same company under a different name)
 * - Otherwise top-3 Levenshtein-similar by name above SIMILARITY_THRESHOLD
 *
 * The fetcher is injected so this works with both the web and admin SDKs.
 * `fetchAllForLikeMatch` returns a pre-filtered set the caller can constrain
 * (e.g. limit to non-archived prospects). It SHOULD be cheap.
 */
export const SIMILARITY_THRESHOLD = 0.85;

export async function findDuplicateCandidates(
  query: DedupQuery,
  fetchByNormalizedName: (name: string) => Promise<Prospect[]>,
  fetchByWebsite: (website: string) => Promise<Prospect[]>,
  fetchAllForLikeMatch: () => Promise<Prospect[]>,
): Promise<DedupCandidate[]> {
  const out = new Map<string, DedupCandidate>();

  // 1) Exact normalized-name match
  const nameMatches = await fetchByNormalizedName(query.nameNormalized);
  for (const p of nameMatches) {
    if (!p.id) continue;
    out.set(p.id, { prospect: p, reason: 'exact_name', similarity: 1 });
  }

  // 2) Exact website match (independent of name)
  if (query.websiteNormalized) {
    const websiteMatches = await fetchByWebsite(query.websiteNormalized);
    for (const p of websiteMatches) {
      if (!p.id) continue;
      // If we already have it as exact_name, keep the stronger reason.
      if (!out.has(p.id)) {
        out.set(p.id, { prospect: p, reason: 'exact_website', similarity: 1 });
      }
    }
  }

  // 3) Fuzzy name similarity — only if we don't already have 3 exact hits
  if (out.size < 3) {
    const all = await fetchAllForLikeMatch();
    const fuzzy: DedupCandidate[] = [];
    for (const p of all) {
      if (!p.id || out.has(p.id)) continue;
      const sim = nameSimilarity(query.nameNormalized, p.companyNameNormalized || '');
      if (sim >= SIMILARITY_THRESHOLD) {
        fuzzy.push({ prospect: p, reason: 'similar_name', similarity: sim });
      }
    }
    fuzzy.sort((a, b) => b.similarity - a.similarity);
    for (const c of fuzzy.slice(0, 3 - out.size)) {
      if (c.prospect.id) out.set(c.prospect.id, c);
    }
  }

  return Array.from(out.values()).sort((a, b) => b.similarity - a.similarity);
}
