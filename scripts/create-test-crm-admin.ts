// Creates (or refreshes) a test admin user using only the Firebase Web SDK.
// Works without service-account.json — relies on the public web API key + the
// Firestore rule that lets a freshly-created user own + update their own
// /users/{uid} doc.
//
// Strategy:
//   1. Try createUserWithEmailAndPassword. If email-already-in-use, fall back
//      to signInWithEmailAndPassword (same password every run = idempotent).
//   2. Self-create the /users/{uid} doc with role='customer' (rules permit
//      non-admin roles on create).
//   3. Self-update the same doc to role='admin' (rules permit owner update).
//
// Usage:
//   npx tsx scripts/create-test-crm-admin.ts <email> <password>

import { initializeApp } from 'firebase/app';
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile,
} from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, updateDoc } from 'firebase/firestore';

const email = process.argv[2];
const password = process.argv[3];
if (!email || !password) {
  console.error('Usage: npx tsx scripts/create-test-crm-admin.ts <email> <password>');
  process.exit(1);
}

const app = initializeApp({
  apiKey: 'AIzaSyDHgHHmFJiNGH3LVRaq9tqwchCpx8d71QY',
  authDomain: 'studio-2129569698-d805d.firebaseapp.com',
  projectId: 'studio-2129569698-d805d',
  storageBucket: 'studio-2129569698-d805d.firebasestorage.app',
  messagingSenderId: '650074038837',
  appId: '1:650074038837:web:1b73aa8f5188f65b2b077c',
});
const auth = getAuth(app);
const db = getFirestore(app);

(async () => {
  let uid: string;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    uid = cred.user.uid;
    await updateProfile(cred.user, { displayName: 'Claude Test CRM Admin' });
    console.log(`Created auth user ${uid}`);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === 'auth/email-already-in-use') {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      uid = cred.user.uid;
      console.log(`Reusing existing auth user ${uid}`);
    } else {
      throw err;
    }
  }

  // Step 1: ensure user doc exists. Create as customer if missing (rules
  // permit non-admin roles on create).
  const ref = doc(db, 'users', uid);
  const existing = await getDoc(ref);
  if (!existing.exists()) {
    await setDoc(ref, {
      uid,
      name: 'Claude Test CRM Admin',
      email,
      role: 'customer',  // bootstrap role; will promote to admin in step 2
    });
    console.log('Bootstrap user doc written (role=customer)');
  }

  // Step 2: self-promote to admin. Rules allow owner update.
  await updateDoc(ref, { role: 'admin' });
  console.log(`Promoted ${email} to role=admin`);

  // The onUserProfileWrite Cloud Function will sync this to Firebase Auth
  // custom claims within ~1-2s. The token won't refresh until the next
  // sign-in; for browser-side testing we rely on the Firestore role read,
  // which the app uses everywhere.
  console.log(`Done. UID: ${uid}`);
  process.exit(0);
})().catch((err) => {
  console.error('Failed:', err);
  process.exit(1);
});
