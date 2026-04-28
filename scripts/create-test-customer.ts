import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
const sa = require('../service-account.json');
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
const db = getFirestore();
const auth = getAuth();

const COMPANY_ID = 'Yzf6ucrafGkOPqbqCJpl'; // Noticieros Televisa / Comedor N+
const NAME = 'Claude Test (N+)';

const EMAIL = process.env.TEST_CUSTOMER_EMAIL;
const PASSWORD = process.env.TEST_CUSTOMER_PASSWORD;

if (!EMAIL || !PASSWORD) {
  console.error(
    'Usage: TEST_CUSTOMER_EMAIL=<email> TEST_CUSTOMER_PASSWORD=<password> npx tsx scripts/create-test-customer.ts'
  );
  console.error('Both TEST_CUSTOMER_EMAIL and TEST_CUSTOMER_PASSWORD env vars are required.');
  process.exit(1);
}

(async () => {
  let uid: string;
  try {
    const u = await auth.getUserByEmail(EMAIL);
    uid = u.uid;
    console.log('Reusing existing auth user', uid);
    await auth.updateUser(uid, { password: PASSWORD, displayName: NAME, emailVerified: true });
  } catch {
    const u = await auth.createUser({ email: EMAIL, password: PASSWORD, displayName: NAME, emailVerified: true });
    uid = u.uid;
    console.log('Created auth user', uid);
  }
  await auth.setCustomUserClaims(uid, { role: 'customer', companyId: COMPANY_ID });
  await db.doc(`users/${uid}`).set({
    uid,
    name: NAME,
    email: EMAIL,
    role: 'customer',
    companyId: COMPANY_ID,
    createdAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log('userProfile written, claims set.');
  console.log(`credentials applied for ${EMAIL} (uid=${uid}, companyId=${COMPANY_ID})`);
})();
