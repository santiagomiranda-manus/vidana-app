import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const sa = require('../service-account.json');
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
const COMPANY = 'Yzf6ucrafGkOPqbqCJpl';
(async () => {
  const db = getFirestore();
  const snap = await db.collection(`companies/${COMPANY}/consumptions`)
    .where('employeeId', '==', '9ys4aHtigzP5NvlTNgPb5Qeh0WF3')
    .where('status', '==', 'pending')
    .limit(1)
    .get();
  if (snap.empty) {
    console.log('no orders');
    return;
  }
  const doc = snap.docs[0];
  console.log('completing', doc.id, JSON.stringify(doc.data().items?.map((i: any) => i.menuItemName) ?? []));
  await doc.ref.update({ status: 'completed' });
  console.log('done');
})();
