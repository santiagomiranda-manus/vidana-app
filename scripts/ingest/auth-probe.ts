import { existsSync, readdirSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

async function main() {
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

  const dir = join(homedir(), '.config/firebase');
  const files = existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('application_default_credentials.json'))
    : [];
  if (!files.length) {
    console.error('No ADC file found');
    process.exit(1);
  }
  process.env.GOOGLE_APPLICATION_CREDENTIALS = join(dir, files[0]);
  console.log('Using ADC:', process.env.GOOGLE_APPLICATION_CREDENTIALS);

  initializeApp({ credential: applicationDefault(), projectId: 'studio-2129569698-d805d' });
  const db = getFirestore();

  // Cheap read: list 1 doc from catalogItems
  const snap = await db.collection('catalogItems').limit(1).get();
  console.log('OK. catalogItems sample size:', snap.size);
}

main().catch((e) => {
  console.error('FAIL:', e.message);
  process.exit(1);
});
