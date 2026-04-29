// scripts/research-prospect.ts
//
// Add or refresh a CRM prospect from research synthesized in the Claude
// Code conversation. Web-SDK based — no service-account.json required.
//
// USAGE
//
//   npx tsx scripts/research-prospect.ts "Tiendas Soriana" \
//     --location "Monterrey, NL" \
//     --website https://soriana.com \
//     --industry Retail \
//     --size 1000+ \
//     --contact "Andrea Pérez:Directora RH:andrea@soriana.com" \
//     --contact "Carlos Ruiz:VP Ops" \
//     --source https://soriana.com/about \
//     --source https://example.com/news/2026/04/soriana-corporate \
//     --summary-file /tmp/soriana-research.md
//
//   echo "Soriana opera 800+ tiendas..." | npx tsx scripts/research-prospect.ts "Tiendas Soriana" \
//     --location "Monterrey, NL"
//
// FLAGS
//
//   --location "<city>[, <state>]"   required
//   --website <url>                  optional
//   --industry <text>                optional
//   --size <bucket>                  optional: <50 | 50-200 | 200-1000 | 1000+
//   --contact "Name:Role:Email:Phone"   repeatable (anything after Name is optional)
//   --source <url>                   repeatable
//   --summary-file <path>            optional; otherwise summary is read from stdin
//   --update <prospectId>            refresh research on an existing prospect (notes untouched)
//   --force                          skip dedup confirmation (still prints candidates)
//   --dry-run                        print the doc that would be written, don't commit
//
// AUTH
//
// Set VIDANA_ADMIN_EMAIL and VIDANA_ADMIN_PASSWORD env vars to sign in as
// any admin-tier user. If unset, falls back to the test admin
// (claude-test+crm-admin@vidana.com.mx) using the password from
// /tmp/crm-test-password.txt — for Claude Code testing only.

import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore, collection, addDoc, doc, updateDoc, getDoc, getDocs, query, where, limit,
} from 'firebase/firestore';
import { readFileSync, existsSync } from 'fs';
import {
  normalizeCompanyName, normalizeWebsite, findDuplicateCandidates,
  type DedupCandidate,
} from '../src/lib/prospect-dedup';
import type { Prospect, ProspectContact, ProspectSizeBucket } from '../src/lib/types';

interface ParsedArgs {
  companyName: string;
  location?: string;
  website?: string;
  industry?: string;
  size?: ProspectSizeBucket;
  contacts: ProspectContact[];
  sources: string[];
  summaryFile?: string;
  updateId?: string;
  force: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  if (argv.length === 0) usage('missing company name');
  const out: ParsedArgs = {
    companyName: argv[0],
    contacts: [],
    sources: [],
    force: false,
    dryRun: false,
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? usage(`missing value for ${a}`);
    switch (a) {
      case '--location':       out.location = next(); break;
      case '--website':        out.website = next(); break;
      case '--industry':       out.industry = next(); break;
      case '--size':           out.size = next() as ProspectSizeBucket; break;
      case '--contact':        out.contacts.push(parseContact(next())); break;
      case '--source':         out.sources.push(next()); break;
      case '--summary-file':   out.summaryFile = next(); break;
      case '--update':         out.updateId = next(); break;
      case '--force':          out.force = true; break;
      case '--dry-run':        out.dryRun = true; break;
      default: usage(`unknown flag: ${a}`);
    }
  }
  return out;
}

function parseContact(s: string): ProspectContact {
  const parts = s.split(':').map((x) => x.trim());
  if (!parts[0]) usage('contact name required');
  const c: ProspectContact = { name: parts[0] };
  if (parts[1]) c.role = parts[1];
  if (parts[2]) c.email = parts[2];
  if (parts[3]) c.phone = parts[3];
  return c;
}

function parseLocation(s: string | undefined): { city: string; state?: string; country?: string } | null {
  if (!s) return null;
  const parts = s.split(',').map((x) => x.trim()).filter(Boolean);
  if (!parts[0]) return null;
  return {
    city: parts[0],
    ...(parts[1] ? { state: parts[1] } : {}),
    country: 'MX',
  };
}

function usage(msg: string): never {
  console.error(`Error: ${msg}`);
  console.error('See header of scripts/research-prospect.ts for usage.');
  process.exit(1);
}

async function readSummary(args: ParsedArgs): Promise<string> {
  if (args.summaryFile) return readFileSync(args.summaryFile, 'utf8');
  if (process.stdin.isTTY) usage('no summary provided. Use --summary-file or pipe via stdin.');
  return await new Promise<string>((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
  });
}

function resolveCredentials(): { email: string; password: string } {
  const email = process.env.VIDANA_ADMIN_EMAIL;
  const password = process.env.VIDANA_ADMIN_PASSWORD;
  if (email && password) return { email, password };
  // Test-admin fallback for Claude Code workflows.
  if (existsSync('/tmp/crm-test-password.txt')) {
    const txt = readFileSync('/tmp/crm-test-password.txt', 'utf8').trim();
    const m = txt.match(/PASSWORD_FOR_TESTS=(.+)/);
    if (m) return { email: 'claude-test+crm-admin@vidana.com.mx', password: m[1] };
  }
  usage('set VIDANA_ADMIN_EMAIL + VIDANA_ADMIN_PASSWORD env vars (or have /tmp/crm-test-password.txt for the test admin).');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const app = initializeApp({
    apiKey: 'AIzaSyDHgHHmFJiNGH3LVRaq9tqwchCpx8d71QY',
    authDomain: 'studio-2129569698-d805d.firebaseapp.com',
    projectId: 'studio-2129569698-d805d',
  });
  const auth = getAuth(app);
  const db = getFirestore(app);

  const { email, password } = resolveCredentials();
  await signInWithEmailAndPassword(auth, email, password);
  const uid = auth.currentUser!.uid;

  const summary = (await readSummary(args)).trim();
  if (!summary) usage('summary is empty');

  const now = new Date().toISOString();
  const research = {
    summary,
    sources: args.sources,
    generatedAt: now,
    generatedBy: uid,
  };

  // ── UPDATE FLOW ────────────────────────────────────────────────────────
  if (args.updateId) {
    const ref = doc(db, 'prospects', args.updateId);
    const snap = await getDoc(ref);
    if (!snap.exists()) usage(`no prospect with id ${args.updateId}`);
    if (args.dryRun) {
      console.log('[dry-run] would update only the research field on:', args.updateId);
      console.log(JSON.stringify({ research }, null, 2));
      process.exit(0);
    }
    await updateDoc(ref, { research, updatedAt: now });
    console.log(`✓ Updated research for prospect ${args.updateId}`);
    console.log(`  https://vidana.com.mx/prospectos?id=${args.updateId}`);
    process.exit(0);
  }

  // ── CREATE FLOW ────────────────────────────────────────────────────────
  const location = parseLocation(args.location) ?? usage('--location required (e.g. "Monterrey, NL")');
  const nameNormalized = normalizeCompanyName(args.companyName);
  const websiteNormalized = normalizeWebsite(args.website);

  const candidates = await findDuplicateCandidates(
    { nameNormalized, websiteNormalized },
    async (n) => {
      const q = query(
        collection(db, 'prospects'),
        where('archived', '==', false),
        where('companyNameNormalized', '==', n),
        limit(5),
      );
      const s = await getDocs(q);
      return s.docs.map((d) => ({ id: d.id, ...(d.data() as Prospect) }));
    },
    async (w) => {
      const q = query(
        collection(db, 'prospects'),
        where('archived', '==', false),
        where('websiteNormalized', '==', w),
        limit(5),
      );
      const s = await getDocs(q);
      return s.docs.map((d) => ({ id: d.id, ...(d.data() as Prospect) }));
    },
    async () => {
      const q = query(collection(db, 'prospects'), where('archived', '==', false), limit(200));
      const s = await getDocs(q);
      return s.docs.map((d) => ({ id: d.id, ...(d.data() as Prospect) }));
    },
  );

  if (candidates.length > 0) {
    console.log(`\n⚠  Found ${candidates.length} possible duplicate(s):`);
    candidates.forEach((c: DedupCandidate) => {
      const sim = c.reason === 'similar_name' ? ` (${Math.round(c.similarity * 100)}%)` : '';
      console.log(`   ${c.prospect.id} | ${c.prospect.companyName} | ${c.reason}${sim}`);
    });
    if (!args.force) {
      console.log('\nAborting. Run with --force to create anyway, or --update <id> to refresh research on an existing prospect.');
      process.exit(2);
    }
    console.log('\n--force given, creating anyway.');
  }

  const docData: Omit<Prospect, 'id'> = {
    companyName: args.companyName,
    companyNameNormalized: nameNormalized,
    location,
    ...(args.industry ? { industry: args.industry } : {}),
    ...(args.website ? { website: args.website } : {}),
    ...(websiteNormalized ? { websiteNormalized } : {}),
    ...(args.size ? { size: args.size } : {}),
    stage: 'cold',
    contacts: args.contacts,
    research,
    last_activity_at: now,
    last_activity_type: 'created',
    source: 'ai_research',
    addedVia: 'claude_code',
    archived: false,
    createdAt: now,
    updatedAt: now,
    createdBy: 'service_account',
  };

  if (args.dryRun) {
    console.log('[dry-run] would create:');
    console.log(JSON.stringify(docData, null, 2));
    process.exit(0);
  }

  const ref = await addDoc(collection(db, 'prospects'), docData);
  await addDoc(collection(db, 'prospects', ref.id, 'activities'), {
    type: 'created',
    payload: {},
    at: now,
    by: 'service_account',
  });

  console.log(`\n✓ Created prospect`);
  console.log(`  id:    ${ref.id}`);
  console.log(`  name:  ${args.companyName}`);
  console.log(`  city:  ${location.city}${location.state ? ', ' + location.state : ''}`);
  console.log(`  link:  https://vidana.com.mx/prospectos?id=${ref.id}`);
  process.exit(0);
}

main().catch((e) => {
  console.error('Failed:', e);
  process.exit(1);
});
