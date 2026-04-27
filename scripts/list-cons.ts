import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const sa = require('../service-account.json');
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
(async () => {
  const db = getFirestore();
  const snap = await db.collection('companies/Yzf6ucrafGkOPqbqCJpl/consumptions').where('employeeId', '==', '9ys4aHtigzP5NvlTNgPb5Qeh0WF3').get();
  console.log('found', snap.size);
  snap.forEach(d => { const x = d.data() as any; console.log(d.id, '|', x.status, '|', x.totalAmount, '|', x.orderNumber, '|items:', JSON.stringify(x.items?.map?.((i:any)=>({id:i.itemId, name:i.name})) ?? x.items)); });
})();
