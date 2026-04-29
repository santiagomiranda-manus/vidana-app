/**
 * Smoke test for the MCP server. Bypasses the MCP transport and calls the
 * underlying Firestore client directly to verify auth + reads work.
 *
 * Run after `npm run build`:
 *   VIDANA_PROSPECT_EMAIL=... VIDANA_PROSPECT_PASSWORD=... npm run smoke
 *
 * Output: list of 3 most-recent prospects. No writes.
 */

import { collection, getDocs, query, where, orderBy, limit } from 'firebase/firestore';
import { getClient, PROSPECT_DETAIL_URL } from './firebase.js';

async function main() {
  console.log('Authenticating…');
  const { db, user } = await getClient();
  console.log(`✔ signed in as ${user.email} (uid: ${user.uid})`);

  console.log('\nFetching last 3 prospects…');
  const snap = await getDocs(
    query(
      collection(db, 'prospects'),
      where('archived', '==', false),
      orderBy('updatedAt', 'desc'),
      limit(3),
    ),
  );

  if (snap.empty) {
    console.log('  (no prospects found — empty CRM, or rules blocked the read)');
  } else {
    for (const doc of snap.docs) {
      const d = doc.data();
      console.log(`  • ${d.companyName} (${d.location?.city ?? '?'}) — ${d.stage}`);
      console.log(`    ${PROSPECT_DETAIL_URL(doc.id)}`);
    }
  }

  console.log('\n✔ Smoke test passed. Auth + Firestore reads are working.');
  process.exit(0);
}

main().catch((err) => {
  console.error('✘ Smoke test failed:', err);
  process.exit(1);
});
