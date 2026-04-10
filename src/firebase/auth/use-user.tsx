
'use client';

import { useState, useEffect, useRef } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth, useFirestore } from '@/firebase';

export function useUser() {
  const auth = useAuth();
  const firestore = useFirestore();
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const lastClaimsTs = useRef<number | null>(null);

  useEffect(() => {
    if (!auth) {
        setIsLoading(false);
        return;
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, [auth]);

  // Watch for custom claims updates and force token refresh
  useEffect(() => {
    if (!user || !firestore) return;

    const unsub = onSnapshot(
      doc(firestore, `users/${user.uid}`),
      (snap) => {
        const data = snap.data();
        if (!data?._claimsUpdatedAt) return;
        const ts = data._claimsUpdatedAt.toMillis?.() ?? 0;
        if (lastClaimsTs.current !== null && ts > lastClaimsTs.current) {
          // Claims changed — force token refresh so Firestore rules pick up new claims
          user.getIdToken(true).catch(() => {});
        }
        lastClaimsTs.current = ts;
      },
      () => {} // ignore errors
    );

    return () => unsub();
  }, [user, firestore]);

  return { user, isLoading };
}
