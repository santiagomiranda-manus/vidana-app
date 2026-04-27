import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
const sa = require('../service-account.json');
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
const db = getFirestore();
const auth = getAuth();

const COMPANY_ID = 'Yzf6ucrafGkOPqbqCJpl'; // Noticieros Televisa / Comedor N+
const EMAIL = 'claude-test+nmas@vidana.com.mx';
const PASSWORD = 'TestN+2026!';
const NAME = 'Claude Test (N+)';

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
  console.log(JSON.stringify({ uid, email: EMAIL, password: PASSWORD, companyId: COMPANY_ID }, null, 2));
})();
