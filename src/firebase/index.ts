
'use client';

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, Firestore, DocumentReference, Query } from 'firebase/firestore';
import { getAuth, Auth, browserSessionPersistence, inMemoryPersistence, setPersistence } from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { useMemo } from 'react';
import { useCollection as useCollectionHook } from './firestore/use-collection';
import { useDoc as useDocHook } from './firestore/use-doc';
import { firebaseConfig } from './config';
import { useUser as useUserHook } from './auth/use-user';
import {
  FirebaseProvider,
  useFirebaseApp,
  useFirestore,
  useAuth,
  useFirebase,
  useStorage
} from './provider';
import { FirebaseClientProvider } from './client-provider';

// Helper to get a memoized Auth instance with persistence
const getAuthInstance = (app: FirebaseApp): Auth => {
    const auth = getAuth(app);
    // Use a flag to ensure persistence is only set once
    if (!(auth as any)._persistenceInitialized) {
        (auth as any)._persistenceInitialized = true;
        setPersistence(auth, typeof window !== 'undefined' ? browserSessionPersistence : inMemoryPersistence)
            .catch((error) => {
                console.error("Firebase persistence error:", error);
            });
    }
    return auth;
};


// App Check init — gated on NEXT_PUBLIC_RECAPTCHA_SITE_KEY presence.
// Until enforcement is flipped on in Firebase Console, this is a no-op for
// rules/data access; tokens are attached to requests but unverified server-side.
// Wrapped in try/catch so a misconfigured key never bricks app load.
function initAppCheckOnce(app: FirebaseApp) {
    if (typeof window === 'undefined') return;
    const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
    if (!siteKey) return;
    const flag = '__vidanaAppCheckInitialized';
    if ((globalThis as any)[flag]) return;
    try {
        // Dev-only debug token — prints to console on first load; add to
        // Firebase Console → App Check → Apps → Manage debug tokens.
        if (process.env.NODE_ENV !== 'production') {
            (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
        }
        initializeAppCheck(app, {
            provider: new ReCaptchaV3Provider(siteKey),
            isTokenAutoRefreshEnabled: true,
        });
        (globalThis as any)[flag] = true;
    } catch (err) {
        // Don't fail app boot on App Check errors — log and continue.
        console.error('[firebase] App Check init failed', err);
    }
}

export function initializeFirebase() {
    const isFirstInit = getApps().length === 0;
    const app = isFirstInit ? initializeApp(firebaseConfig) : getApps()[0];
    if (isFirstInit) initAppCheckOnce(app);
    // Use persistentLocalCache with IndexedDB so data survives page reloads.
    // Multi-tab manager allows multiple tabs to share the same cache.
    // This only runs client-side (FirebaseClientProvider guards SSR).
    const firestore = isFirstInit
        ? initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
        : getFirestore(app);
    const auth = getAuthInstance(app);
    const storage = getStorage(app);
    return { app, auth, firestore, storage };
}

export function useMemoFirebase<T extends Query | DocumentReference>(queryFactory: () => T | null, deps: any[]): (T & { __memo?: boolean }) | null {
    const firestore = useFirestore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const memoizedQuery = useMemo(() => {
      if (!firestore) return null;
      const query = queryFactory();
      if(query){
        (query as any).__memo = true;
      }
      return query
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [firestore, ...deps]);
    return memoizedQuery;
}

// Re-exporting the custom hooks
export const useCollection = useCollectionHook;
export const useDoc = useDocHook;
export const useUser = useUserHook;

// Re-exporting provider and context hooks
export {
  FirebaseProvider,
  FirebaseClientProvider,
  useFirebaseApp,
  useFirestore,
  useAuth,
  useFirebase,
  useStorage
};
