// Upload N+ hero photo to Firebase Storage and patch company.heroImageUrl.
// Usage: npx tsx scripts/upload-nmas-hero.ts [/path/to/image]
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { readFileSync } from 'fs';
import { randomUUID } from 'crypto';
import path from 'path';

const SRC = process.argv[2] || '/tmp/nmas-hero.png';
const COMPANY_ID = 'Yzf6ucrafGkOPqbqCJpl';
const BUCKET = 'studio-2129569698-d805d.firebasestorage.app';

const sa = JSON.parse(readFileSync('./service-account.json', 'utf8'));
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d', storageBucket: BUCKET });

async function main() {
  const ext = path.extname(SRC).toLowerCase() || '.png';
  const dest = `companies/${COMPANY_ID}/portal/hero-${Date.now()}${ext}`;
  const contentType = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  const downloadToken = randomUUID();

  console.log(`📤 Uploading ${SRC}\n   → gs://${BUCKET}/${dest}`);
  const bucket = getStorage().bucket();
  const [file] = await bucket.upload(SRC, {
    destination: dest,
    contentType,
    metadata: {
      cacheControl: 'public, max-age=31536000, immutable',
      metadata: { firebaseStorageDownloadTokens: downloadToken },
    },
  });
  const url = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(dest)}?alt=media&token=${downloadToken}`;
  console.log(`✅ Tokenized URL: ${url}`);

  const db = getFirestore();
  await db.collection('companies').doc(COMPANY_ID).update({ heroImageUrl: url });
  console.log(`✅ companies/${COMPANY_ID}.heroImageUrl updated`);
}
main().catch(e => { console.error(e); process.exit(1); });
