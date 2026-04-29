#!/usr/bin/env node
/**
 * Vidana Prospects MCP server.
 *
 * Three tools, scoped exclusively to the top-level prospects/ collection:
 *
 *   find_prospect_duplicates  — read-only dedup check (run BEFORE add_prospect)
 *   list_recent_prospects     — read-only sanity peek
 *   add_prospect              — create one prospect; runs server-side dedup
 *                                gate unless forceCreate is set
 *
 * No other Firestore collections are reachable from this binary. The server
 * has no Edit/Write tools — Claude Desktop can never modify code through it.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  type DocumentData,
} from 'firebase/firestore';
import { z } from 'zod';

import { getClient, PROSPECT_DETAIL_URL } from './firebase.js';
import {
  ProspectInputSchema,
  normalizeCompanyName,
  normalizeWebsite,
  similarityScore,
  FUZZY_THRESHOLD,
  type ProspectInput,
} from './schema.js';

// ─── Tool: find_prospect_duplicates ──────────────────────────────────────

const FindDupesArgs = z.object({
  companyName: z.string().min(2),
  website: z.string().optional(),
});

interface DupeCandidate {
  id: string;
  companyName: string;
  city?: string;
  stage?: string;
  reason: 'exact_name' | 'exact_website' | 'fuzzy_name';
  score: number;
}

async function findDuplicates(
  companyName: string,
  website?: string,
): Promise<DupeCandidate[]> {
  const { db } = await getClient();
  const nameNorm = normalizeCompanyName(companyName);
  const webNorm = normalizeWebsite(website);

  // 1. Exact normalized-name match (cheap; uses companyNameNormalized index).
  const exactNameSnap = await getDocs(
    query(
      collection(db, 'prospects'),
      where('companyNameNormalized', '==', nameNorm),
      where('archived', '==', false),
      limit(5),
    ),
  );
  const candidates: DupeCandidate[] = [];
  for (const doc of exactNameSnap.docs) {
    const d = doc.data() as DocumentData;
    candidates.push({
      id: doc.id,
      companyName: d.companyName,
      city: d.location?.city,
      stage: d.stage,
      reason: 'exact_name',
      score: 1,
    });
  }

  // 2. Exact website match (uses websiteNormalized index).
  if (webNorm) {
    const webSnap = await getDocs(
      query(
        collection(db, 'prospects'),
        where('websiteNormalized', '==', webNorm),
        where('archived', '==', false),
        limit(5),
      ),
    );
    for (const doc of webSnap.docs) {
      if (candidates.some((c) => c.id === doc.id)) continue;
      const d = doc.data() as DocumentData;
      candidates.push({
        id: doc.id,
        companyName: d.companyName,
        city: d.location?.city,
        stage: d.stage,
        reason: 'exact_website',
        score: 1,
      });
    }
  }

  // 3. Fuzzy name scan over a recent slice (last 500 active prospects).
  // Bounded read; the Firestore web SDK can't do server-side fuzzy.
  const recent = await getDocs(
    query(
      collection(db, 'prospects'),
      where('archived', '==', false),
      orderBy('updatedAt', 'desc'),
      limit(500),
    ),
  );
  for (const doc of recent.docs) {
    if (candidates.some((c) => c.id === doc.id)) continue;
    const d = doc.data() as DocumentData;
    const otherNorm = (d.companyNameNormalized as string) ?? normalizeCompanyName(d.companyName);
    const score = similarityScore(nameNorm, otherNorm);
    if (score >= FUZZY_THRESHOLD) {
      candidates.push({
        id: doc.id,
        companyName: d.companyName,
        city: d.location?.city,
        stage: d.stage,
        reason: 'fuzzy_name',
        score,
      });
    }
  }

  // Highest score first; cap to 8.
  return candidates.sort((a, b) => b.score - a.score).slice(0, 8);
}

// ─── Tool: list_recent_prospects ─────────────────────────────────────────

const ListRecentArgs = z.object({
  limit: z.number().int().min(1).max(50).optional(),
});

async function listRecent(n = 10): Promise<Array<Record<string, unknown>>> {
  const { db } = await getClient();
  // Order by updatedAt — same composite index used by the main app's Lista
  // tab (archived ASC, updatedAt DESC). createdAt isn't indexed for prospects
  // and would fail with failed-precondition.
  const snap = await getDocs(
    query(
      collection(db, 'prospects'),
      where('archived', '==', false),
      orderBy('updatedAt', 'desc'),
      limit(n),
    ),
  );
  return snap.docs.map((doc) => {
    const d = doc.data() as DocumentData;
    return {
      id: doc.id,
      companyName: d.companyName,
      city: d.location?.city,
      stage: d.stage,
      industry: d.industry,
      createdAt: d.createdAt,
      addedVia: d.addedVia,
      url: PROSPECT_DETAIL_URL(doc.id),
    };
  });
}

// ─── Tool: add_prospect ──────────────────────────────────────────────────

interface AddProspectResult {
  ok: true;
  id: string;
  url: string;
  companyName: string;
}

async function addProspect(input: ProspectInput): Promise<AddProspectResult> {
  const { db, user } = await getClient();
  const now = new Date().toISOString();

  // Server-side dedup gate. Even if Claude forgets to call find_prospect_duplicates
  // first, we won't write a duplicate unless forceCreate is explicitly true.
  if (!input.forceCreate) {
    const dupes = await findDuplicates(input.companyName, input.website);
    if (dupes.length > 0) {
      throw new Error(
        `Refusing to create — ${dupes.length} possible duplicate(s) already exist. Run find_prospect_duplicates first, confirm with the user, then re-call with forceCreate: true if it really is a new prospect.\n\nMatches:\n${dupes
          .map(
            (d) =>
              `  • ${d.companyName} (${d.city ?? 'sin ciudad'}, ${d.stage}) — ${d.reason} score=${d.score.toFixed(2)}`,
          )
          .join('\n')}`,
      );
    }
  }

  const nameNormalized = normalizeCompanyName(input.companyName);
  const websiteNormalized = normalizeWebsite(input.website);

  const contacts = (input.contacts ?? []).map((c) => ({
    name: c.name.trim(),
    ...(c.role?.trim() ? { role: c.role.trim() } : {}),
    ...(c.email?.trim() ? { email: c.email.trim() } : {}),
    ...(c.phone?.trim() ? { phone: c.phone.trim() } : {}),
  }));

  const docData: Record<string, unknown> = {
    companyName: input.companyName.trim(),
    companyNameNormalized: nameNormalized,
    location: {
      city: input.city.trim(),
      ...(input.state?.trim() ? { state: input.state.trim() } : {}),
      country: 'MX',
    },
    ...(input.industry?.trim() ? { industry: input.industry.trim() } : {}),
    ...(input.website?.trim() ? { website: input.website.trim() } : {}),
    ...(websiteNormalized ? { websiteNormalized } : {}),
    ...(input.linkedinUrl?.trim() ? { linkedinUrl: input.linkedinUrl.trim() } : {}),
    ...(input.size ? { size: input.size } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.hasCanteen ? { hasCanteen: input.hasCanteen } : {}),
    ...(input.competitor?.trim() ? { competitor: input.competitor.trim() } : {}),
    ...(contacts.length > 0 ? { contacts } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    stage: 'cold',
    stageEnteredAt: now,
    last_activity_at: now,
    last_activity_type: 'created',
    source: 'manual',
    addedVia: 'claude_code',
    archived: false,
    createdAt: now,
    updatedAt: now,
    createdBy: user.uid,
    ...(input.assignToMe !== false ? { assignedTo: user.uid } : {}),
  };

  const ref = await addDoc(collection(db, 'prospects'), docData);

  // Audit-log the create. Best-effort; if it fails the prospect is already
  // written so we don't roll back, just surface the warning.
  try {
    await addDoc(collection(db, 'prospects', ref.id, 'activities'), {
      type: 'created',
      payload: {},
      at: now,
      by: user.uid,
    });
  } catch (err) {
    // Stderr is allowed; stdout is reserved for MCP protocol frames.
    console.error('Warning: failed to write created activity:', err);
  }

  return {
    ok: true,
    id: ref.id,
    url: PROSPECT_DETAIL_URL(ref.id),
    companyName: input.companyName.trim(),
  };
}

// ─── MCP wiring ──────────────────────────────────────────────────────────

const server = new Server(
  {
    name: 'vidana-prospects',
    version: '0.1.0',
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'find_prospect_duplicates',
      description:
        'Check whether a candidate prospect (by company name + optional website) is already in the Vidana CRM. Returns up to 8 candidates with match reason and score. ALWAYS call this before add_prospect.',
      inputSchema: {
        type: 'object',
        properties: {
          companyName: { type: 'string', description: 'Candidate company name (e.g. "Bimbo")' },
          website: {
            type: 'string',
            description: 'Optional website (e.g. "https://grupobimbo.com")',
          },
        },
        required: ['companyName'],
      },
    },
    {
      name: 'list_recent_prospects',
      description:
        'Read-only — list the most recently created prospects. Useful as a sanity check before adding more.',
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'How many to fetch (1-50, default 10)' },
        },
      },
    },
    {
      name: 'add_prospect',
      description:
        'Create a new prospect in the Vidana CRM. Required: companyName, city. Always run find_prospect_duplicates first; if no obvious match, call this. The server runs the dedup check again — pass forceCreate: true to override (only after confirming with the user that it really is a new prospect).',
      inputSchema: {
        type: 'object',
        properties: {
          companyName: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          industry: { type: 'string' },
          website: { type: 'string' },
          linkedinUrl: { type: 'string' },
          size: {
            type: 'string',
            enum: ['<50', '50-200', '200-1000', '1000+'],
            description: 'Estimated employee count bucket.',
          },
          priority: {
            type: 'string',
            enum: ['alta', 'media', 'baja'],
          },
          hasCanteen: {
            type: 'string',
            enum: ['yes', 'no', 'unknown'],
            description: 'Does the prospect already have an in-house canteen?',
          },
          competitor: {
            type: 'string',
            description: 'Known incumbent if any (Sodexo / Eurest / Aramark / ISS / etc.)',
          },
          contacts: {
            type: 'array',
            description: 'Up to 5 contacts.',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                role: { type: 'string' },
                email: { type: 'string' },
                phone: { type: 'string' },
              },
              required: ['name'],
            },
          },
          notes: { type: 'string' },
          assignToMe: {
            type: 'boolean',
            description: 'Default true — the new prospect is assigned to the calling user.',
          },
          forceCreate: {
            type: 'boolean',
            description:
              'Default false. Set to true ONLY after find_prospect_duplicates returned a match that turned out to be a different company.',
          },
        },
        required: ['companyName', 'city'],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: rawArgs } = request.params;
  try {
    if (name === 'find_prospect_duplicates') {
      const args = FindDupesArgs.parse(rawArgs ?? {});
      const result = await findDuplicates(args.companyName, args.website);
      return {
        content: [{ type: 'text', text: JSON.stringify({ candidates: result }, null, 2) }],
      };
    }
    if (name === 'list_recent_prospects') {
      const args = ListRecentArgs.parse(rawArgs ?? {});
      const result = await listRecent(args.limit);
      return {
        content: [{ type: 'text', text: JSON.stringify({ prospects: result }, null, 2) }],
      };
    }
    if (name === 'add_prospect') {
      const args = ProspectInputSchema.parse(rawArgs ?? {});
      const result = await addProspect(args);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown tool: ${name}` }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
// Keep the process alive — server.connect resolves immediately after the
// transport is wired; without this the event loop would have nothing on it
// once the first request handler returns.
process.stdin.resume();
