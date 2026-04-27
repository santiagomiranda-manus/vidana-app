import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const sa = require('../service-account.json');
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
(async () => {
  const fb = await getFirestore().collection('companies/Yzf6ucrafGkOPqbqCJpl/orderFeedback').get();
  console.log('feedback docs:', fb.size);
  fb.forEach(d => console.log(d.id, '|', JSON.stringify(d.data())));
})();
