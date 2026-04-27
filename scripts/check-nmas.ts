import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
const sa = require('../service-account.json');
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
(async () => {
  const d = await getFirestore().doc('companies/Yzf6ucrafGkOPqbqCJpl').get();
  const x = d.data() || {};
  console.log(JSON.stringify({
    name: x.name,
    portalDisplayName: x.portalDisplayName,
    estimatedPrepTime: x.estimatedPrepTime,
    operatingHours: x.operatingHours,
    orderPortalEnabled: x.orderPortalEnabled,
    orderPortalFlags: x.orderPortalFlags,
    paymentMethods: x.paymentMethods,
    takeAwayEnabled: x.takeAwayEnabled,
  }, null, 2));
})();
