import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const sa = require('../service-account.json');
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
const db = getFirestore();
(async () => {
  const snap = await db.collection('companies').get();
  for (const d of snap.docs) {
    const x = d.data() as any;
    console.log(d.id, '|', x.name, '|', x.portalDisplayName ?? '');
  }
})();
