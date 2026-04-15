// scripts/ingest/homologate-catalog.ts
// Dedupes the global catalogItems by canonical-name + unit. For each group of
// near-duplicates (accent/case/whitespace variants of the same product) picks
// ONE canonical doc and rewires every supplierPrices row that pointed at the
// others, then deletes the losers.
//
// Safety: only groups with byte-for-byte identical canonical-name are merged.
// This is intentionally conservative — pack-size / brand-name fuzzy merges
// belong in a separate, human-reviewed pass.
//
// Usage:
//   npx tsx scripts/ingest/homologate-catalog.ts                # dry-run
//   npx tsx scripts/ingest/homologate-catalog.ts --sample=5     # more groups in preview
//   npx tsx scripts/ingest/homologate-catalog.ts --write        # commit merges

import { existsSync, readdirSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const DRY_RUN = !process.argv.includes('--write');
const SAMPLE = Number(process.argv.find((a) => a.startsWith('--sample='))?.split('=')[1] ?? 8);

interface CatalogDoc {
  id: string;
  name: string;
  canonicalUnit: string;
  category?: string;
  createdAt?: string;
}

/** Conservative canonical: strips accents/case/whitespace/punctuation. Same-unit
 * items that normalize to the same string are auto-merged. Zero false positives. */
function canonicalize(name: string, unit: string): string {
  const norm = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^\w\s\d./\-]/g, ' ')  // strip punctuation except . / - _
    .replace(/\s+/g, ' ')
    .trim();
  return `${norm}||${unit.toLowerCase()}`;
}

/** Aggressive canonical for SUGGESTIONS only (no auto-merge). Strips trailing
 * pack-size tokens ("1 kg", "500 g", "3.78 lt"), standalone numbers, common
 * stopwords (de, la, el, con, y, para), and ALL-CAPS brand-like tail tokens
 * (no more than 8 chars) so "ACEITE BUNGE 20 LT" and "Aceite Bunge 20 Lt" stay
 * equivalent. We intentionally do NOT merge these automatically — too risky. */
function aggressiveNorm(name: string, unit: string): string {
  let s = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\w\s\d.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Strip pack-size tokens anywhere in the name
  s = s.replace(
    /\b\d+(?:[.,]\d+)?\s*(?:kg|kgs|kilos?|kilogramos?|gr?|grs?|gramos?|ml|mls|mililitros?|lt|lts|litros?|l|oz|pza|pzas?|piezas?|un|und|unidad)\b/g,
    ' ',
  );
  // Strip bare numbers and trailing "bolsa/lata/caja/bote/pqt" size indicators
  s = s.replace(/\b\d+(?:[.,]\d+)?\b/g, ' ');
  s = s.replace(/\b(bolsa|caja|lata|bote|pqt|paquete|pieza|cj|pz|pzs|cja)\b/g, ' ');
  // Drop stopwords
  s = s.replace(/\b(de|la|el|los|las|con|sin|y|o|para|del|al)\b/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return `${s}||${unit.toLowerCase()}`;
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
  console.log('Fetching catalogItems...');
  const catSnap = await db.collection('catalogItems').get();
  const items: CatalogDoc[] = catSnap.docs.map((d) => ({
    id: d.id,
    name: (d.data().name as string) ?? '',
    canonicalUnit: (d.data().canonicalUnit as string) ?? '',
    category: (d.data().category as string) ?? '',
    createdAt: (d.data().createdAt as string) ?? '',
  }));
  console.log(`Total catalog items: ${items.length}`);

  // Count prices per catalogItem so we can pick the canonical with most prices
  console.log('Fetching supplierPrices to tally usage...');
  const priceSnap = await db.collection('supplierPrices').get();
  const priceCountById = new Map<string, number>();
  for (const p of priceSnap.docs) {
    const id = p.data().catalogItemId as string;
    if (!id) continue;
    priceCountById.set(id, (priceCountById.get(id) ?? 0) + 1);
  }
  console.log(`Total supplierPrices: ${priceSnap.size}`);

  // Group by canonical name + unit
  const groups = new Map<string, CatalogDoc[]>();
  for (const it of items) {
    const key = canonicalize(it.name, it.canonicalUnit);
    const list = groups.get(key) ?? [];
    list.push(it);
    groups.set(key, list);
  }

  const dupeGroups = Array.from(groups.entries()).filter(([, list]) => list.length > 1);
  const totalDupes = dupeGroups.reduce((n, [, list]) => n + (list.length - 1), 0);

  console.log('\n────────────────────────────────────────────');
  console.log(`Duplicate groups found: ${dupeGroups.length}`);
  console.log(`Catalog items to DELETE: ${totalDupes}`);
  console.log(`Catalog items AFTER merge: ${items.length - totalDupes}`);
  console.log('────────────────────────────────────────────');

  // Sort groups by size desc to show the juiciest ones first
  dupeGroups.sort((a, b) => b[1].length - a[1].length);

  const merges: Array<{ canonical: CatalogDoc; losers: CatalogDoc[] }> = [];
  for (const [, list] of dupeGroups) {
    // Pick canonical: most prices → most recent createdAt → alphabetical by name
    list.sort((a, b) => {
      const ca = priceCountById.get(a.id) ?? 0;
      const cb = priceCountById.get(b.id) ?? 0;
      if (ca !== cb) return cb - ca;
      if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) {
        return b.createdAt.localeCompare(a.createdAt);
      }
      return a.name.localeCompare(b.name, 'es');
    });
    const canonical = list[0];
    const losers = list.slice(1);
    merges.push({ canonical, losers });
  }

  console.log('\nSample groups (largest first):');
  for (const m of merges.slice(0, SAMPLE)) {
    const total = 1 + m.losers.length;
    const keep = `${m.canonical.name}  [${priceCountById.get(m.canonical.id) ?? 0} prices]`;
    console.log(`\n  (${total}×) canonical: ${keep}`);
    for (const l of m.losers) {
      console.log(`      drop: ${l.name}  [${priceCountById.get(l.id) ?? 0} prices → rewired]`);
    }
  }
  if (merges.length > SAMPLE) console.log(`\n  … (${merges.length - SAMPLE} more groups)`);

  console.log('\n────────────────────────────────────────────');

  // ── FUZZY SUGGESTIONS (no auto-merge; for manual review) ──
  const canonicalIds = new Set(merges.flatMap((m) => [m.canonical.id, ...m.losers.map((l) => l.id)]));
  const fuzzyGroups = new Map<string, CatalogDoc[]>();
  for (const it of items) {
    if (canonicalIds.has(it.id)) continue; // already handled by safe merge
    const key = aggressiveNorm(it.name, it.canonicalUnit);
    if (!key || key.split('||')[0].length < 3) continue;
    const list = fuzzyGroups.get(key) ?? [];
    list.push(it);
    fuzzyGroups.set(key, list);
  }
  const fuzzyDupes = Array.from(fuzzyGroups.entries())
    .filter(([, list]) => list.length > 1)
    .sort((a, b) => b[1].length - a[1].length);
  const fuzzyTotal = fuzzyDupes.reduce((n, [, list]) => n + (list.length - 1), 0);

  console.log(`\nFuzzy candidate groups (NOT auto-merged): ${fuzzyDupes.length}`);
  console.log(`(Would collapse ~${fuzzyTotal} additional items if approved)`);
  console.log('Review a sample — false positives would mix distinct products:');
  for (const [key, list] of fuzzyDupes.slice(0, SAMPLE)) {
    const base = key.split('||')[0];
    console.log(`\n  "${base}" (${list.length}×)`);
    for (const it of list.slice(0, 6)) {
      console.log(`      ${it.name}  [${priceCountById.get(it.id) ?? 0} price(s)]`);
    }
    if (list.length > 6) console.log(`      … (${list.length - 6} more)`);
  }
  if (fuzzyDupes.length > SAMPLE) {
    console.log(`\n  … (${fuzzyDupes.length - SAMPLE} more fuzzy groups)`);
  }

  console.log('\n────────────────────────────────────────────');

  if (DRY_RUN) {
    console.log('Dry-run only. Re-run with --write to commit (SAFE merges only — fuzzy stays untouched).');
    return;
  }

  // ------- WRITE -------
  // Per group:
  //  1. Update supplierPrices where catalogItemId IN losers.ids → set to canonical.id + canonical.name
  //  2. Delete loser catalogItems
  //
  // Firestore 'in' queries cap at 30 so we query each loser individually — with
  // ~few hundred groups that's still well under a minute.
  const { FieldValue } = await import('firebase-admin/firestore');
  let priceRewires = 0;
  let deletes = 0;
  let groupsDone = 0;

  for (const m of merges) {
    // 1. Find every supplierPrice pointing at a loser and rewire
    for (const l of m.losers) {
      let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
      while (true) {
        let q = db
          .collection('supplierPrices')
          .where('catalogItemId', '==', l.id)
          .orderBy('__name__')
          .limit(400);
        if (cursor) q = q.startAfter(cursor);
        const ps = await q.get();
        if (ps.empty) break;
        const batch = db.batch();
        for (const p of ps.docs) {
          batch.update(p.ref, {
            catalogItemId: m.canonical.id,
            catalogItemName: m.canonical.name,
          });
        }
        await batch.commit();
        priceRewires += ps.size;
        if (ps.size < 400) break;
        cursor = ps.docs[ps.docs.length - 1];
      }
    }
    // 2. Delete loser catalog docs (chunked)
    for (let i = 0; i < m.losers.length; i += 400) {
      const batch = db.batch();
      for (const l of m.losers.slice(i, i + 400)) {
        batch.delete(db.collection('catalogItems').doc(l.id));
      }
      await batch.commit();
      deletes += Math.min(400, m.losers.length - i);
    }
    groupsDone++;
    if (groupsDone % 25 === 0) {
      console.log(`Progress: ${groupsDone}/${merges.length} groups · ${priceRewires} prices rewired · ${deletes} items deleted`);
    }
  }
  console.log(`\n✓ Done. Merged ${merges.length} groups · rewired ${priceRewires} prices · deleted ${deletes} catalog items.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
