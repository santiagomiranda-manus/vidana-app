// scripts/ingest/subdivide-abarrotes.ts
// Re-classifies items currently in "Abarrotes" into three finer buckets:
//   - Limpieza   — cleaning chemicals (detergents, bleach, soaps, disinfectants)
//   - Jarcería   — cleaning tools & implements (brooms, brushes, mops, buckets, fibers)
//   - Abarrotes  — everything else (food/pantry, packaging, disposables)
//
// Only touches docs where category === "Abarrotes". Other categories are left alone.
//
// Usage:
//   npx tsx scripts/ingest/subdivide-abarrotes.ts            # dry-run
//   npx tsx scripts/ingest/subdivide-abarrotes.ts --sample=8 # more examples per bucket
//   npx tsx scripts/ingest/subdivide-abarrotes.ts --write

import { existsSync, readdirSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const DRY_RUN = !process.argv.includes('--write');
const SAMPLE = Number(process.argv.find((a) => a.startsWith('--sample='))?.split('=')[1] ?? 5);

type Bucket = 'Limpieza' | 'Jarcería' | 'Abarrotes';

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Cleaning TOOLS — physical implements. Jarcería (Mexican term). */
const JARCERIA_PATTERNS: RegExp[] = [
  /\b(escoba|escobeta|escobill[oó]n|cepillo|trapeador|mechudo|mop|fregona|jerga)\b/i,
  /\b(fibra(?:\s+(?:roja|verde|negra|industrial|blanca|para))?|esponja|estropajo|tallador)\b/i,
  /\b(recogedor|jalador(?:\s+de\s+(?:piso|agua|hule))?)\b/i,
  /\b(cubeta|balde|tina|tinaco|tarro(?:\s+(?:de|con)\s+)?)\b/i,
  /\b(sacudidor|plumero|palo\s+de\s+escoba|mango\s+(?:para|de)\s+(?:escoba|trapeador|mop|jalador|escobet))\b/i,
  /\b(cubeta\s+(?:con|de)|bote\s+(?:de\s+basura|basurero)|basurero)\b/i,
  /\b(guante\s+(?:de\s+)?(?:latex|nitrilo|hule|industrial|limpieza))\b/i,
  /\b(pa[ñn]o\s+(?:microfibra|de\s+cocina|para\s+limpiar|limpiador)|microfibra)\b/i,
  // Brush variants with product codes
  /\b(cepillo\s+(?:pbt|nylon|radiador|bilevel|bi-level|para))\b/i,
];

/** Cleaning CHEMICALS/LIQUIDS — Limpieza. */
const LIMPIEZA_PATTERNS: RegExp[] = [
  /\b(detergente|desengrasante|desengrasan|cloro|lavalo[sz]a|lavatrastes|lavaplatos|limpiador|limpiavidrios)\b/i,
  /\b(desinfectante|sanitizante|sarricida|quitagrasa|blanqueador|quitamanchas|antigrasa|antisarro|antical)\b/i,
  /\b(cera\s+(?:para\s+)?piso|shampoo\s+(?:para\s+)?(?:alfombra|auto)|selladora|pulidora\s+liquida)\b/i,
  /\b(ambientador|aromatizante|desodorante\s+(?:de\s+)?(?:ambiente|ba[ñn]o|piso)|air\s+wick|glade)\b/i,
  /\b(pledge|mr\.?\s*m[uú]sculo|fabuloso|pinol|axi[oó]n|ariel|foca|ace\b|suavitel|maestro\s+limpio|lysol|clorox)\b/i,
  /\b(jab[oó]n\s+(?:para|liquido|de\s+(?:tocador|manos|trastes|barra|neutro|industrial)))\b/i,
  // Standalone "jabón" is ambiguous — only trigger when combined with a cleaning context above
];

function classify(name: string): Bucket {
  const norm = normalize(name);
  for (const re of JARCERIA_PATTERNS) {
    if (re.test(name) || re.test(norm)) return 'Jarcería';
  }
  for (const re of LIMPIEZA_PATTERNS) {
    if (re.test(name) || re.test(norm)) return 'Limpieza';
  }
  return 'Abarrotes';
}

async function initFirestore() {
  const { initializeApp, cert, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const saPath = './service-account.json';
  if (existsSync(saPath)) {
    const sa = JSON.parse(readFileSync(saPath, 'utf8'));
    initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
    console.log('Auth: service-account.json');
  } else {
    const dir = join(homedir(), '.config/firebase');
    const files = existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('application_default_credentials.json'))
      : [];
    if (files.length && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      process.env.GOOGLE_APPLICATION_CREDENTIALS = join(dir, files[0]);
    }
    initializeApp({ credential: applicationDefault(), projectId: 'studio-2129569698-d805d' });
  }
  return getFirestore();
}

async function main() {
  const db = await initFirestore();
  console.log('Fetching catalogItems where category === "Abarrotes"...');
  const snap = await db
    .collection('catalogItems')
    .where('category', '==', 'Abarrotes')
    .get();
  console.log(`Abarrotes count: ${snap.size}`);

  const toUpdate: Array<{ id: string; name: string; to: Bucket }> = [];
  const byBucket = new Map<Bucket, string[]>();
  let staying = 0;

  for (const doc of snap.docs) {
    const name = (doc.data().name as string) ?? '';
    const bucket = classify(name);
    if (bucket === 'Abarrotes') {
      staying++;
      continue;
    }
    toUpdate.push({ id: doc.id, name, to: bucket });
    const list = byBucket.get(bucket) ?? [];
    list.push(name);
    byBucket.set(bucket, list);
  }

  console.log('\n────────────────────────────────────────────');
  console.log(`Staying in Abarrotes: ${staying}`);
  console.log(`Moving out:           ${toUpdate.length}`);
  console.log('────────────────────────────────────────────');
  for (const cat of ['Limpieza', 'Jarcería'] as Bucket[]) {
    const items = byBucket.get(cat) ?? [];
    console.log(`\n${cat}: ${items.length}`);
    for (const n of items.slice(0, SAMPLE)) console.log(`  • ${n}`);
    if (items.length > SAMPLE) console.log(`  … (${items.length - SAMPLE} more)`);
  }
  console.log('\n────────────────────────────────────────────');

  if (DRY_RUN) {
    console.log('Dry-run only. Re-run with --write to commit.');
    return;
  }

  const CHUNK = 400;
  let written = 0;
  for (let i = 0; i < toUpdate.length; i += CHUNK) {
    const batch = db.batch();
    for (const u of toUpdate.slice(i, i + CHUNK)) {
      batch.update(db.collection('catalogItems').doc(u.id), { category: u.to });
    }
    await batch.commit();
    written += Math.min(CHUNK, toUpdate.length - i);
    console.log(`Updated ${written} / ${toUpdate.length}`);
  }
  console.log(`\n✓ Done. ${written} catalog items moved out of Abarrotes.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
