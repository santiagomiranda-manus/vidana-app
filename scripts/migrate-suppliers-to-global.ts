// scripts/migrate-suppliers-to-global.ts
// One-shot script: copies every companies/{id}/suppliers/* doc to the global
// top-level /suppliers collection, deduping by case-insensitive name.
// Leaves the source docs in place so we can verify before deleting.

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';

const sa = JSON.parse(readFileSync('./service-account.json', 'utf8'));
initializeApp({ credential: cert(sa) });
const db = getFirestore();

async function main() {
  const companies = await db.collection('companies').get();
  const seen = new Map<string, string>(); // lower(name) -> newId
  let created = 0, skipped = 0;

  for (const c of companies.docs) {
    const sub = await c.ref.collection('suppliers').get();
    for (const s of sub.docs) {
      const data = s.data() as any;
      const key = (data.name ?? '').trim().toLowerCase();
      if (!key) { skipped++; continue; }
      if (seen.has(key)) { skipped++; continue; }

      const ref = db.collection('suppliers').doc();
      await ref.set({
        name: data.name,
        contactName: data.contact ?? data.contactName ?? undefined,
        phone: data.phone ?? undefined,
        email: data.email ?? undefined,
        active: data.active ?? true,
        createdAt: data.createdAt ?? new Date().toISOString(),
        createdBy: data.createdBy ?? 'migration',
      });
      seen.set(key, ref.id);
      created++;
      console.log(`  + ${data.name} -> ${ref.id}`);
    }
  }

  console.log(`\nDone. created=${created} skipped=${skipped}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
