/**
 * Firebase Web SDK client for the MCP server.
 *
 * Uses email/password auth (Andrés's andres@vidana.com.mx admin user).
 * Firebase web config is hardcoded — those values are NEXT_PUBLIC_* in the
 * main app and ship in the public JS bundle, so they're not secret.
 *
 * The server only ever reads + writes top-level prospects/. Firestore rules
 * (see /firestore.rules in the main app) enforce admin-tier on these
 * collections, so even if a tool were misused it can't reach company data.
 */

import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, type User } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDHgHHmFJiNGH3LVRaq9tqwchCpx8d71QY',
  authDomain: 'studio-2129569698-d805d.firebaseapp.com',
  projectId: 'studio-2129569698-d805d',
  storageBucket: 'studio-2129569698-d805d.firebasestorage.app',
  messagingSenderId: '650074038837',
  appId: '1:650074038837:web:1b73aa8f5188f65b2b077c',
};

let cachedClient: { db: Firestore; user: User } | null = null;

export async function getClient(): Promise<{ db: Firestore; user: User }> {
  if (cachedClient) return cachedClient;

  const email = process.env.VIDANA_PROSPECT_EMAIL?.trim();
  const password = process.env.VIDANA_PROSPECT_PASSWORD;
  if (!email || !password) {
    throw new Error(
      'Missing credentials. Set VIDANA_PROSPECT_EMAIL and VIDANA_PROSPECT_PASSWORD in the MCP server environment (claude_desktop_config.json env block).',
    );
  }

  const app = initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app);
  const db = getFirestore(app);

  const cred = await signInWithEmailAndPassword(auth, email, password);
  cachedClient = { db, user: cred.user };
  return cachedClient;
}

export const PROSPECT_DETAIL_URL = (id: string) =>
  `https://vidana.com.mx/prospectos?id=${encodeURIComponent(id)}`;
