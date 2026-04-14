'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { doc } from 'firebase/firestore';
import { useFirebase, useUser, useDoc, useMemoFirebase } from '@/firebase';
import type { UserProfile } from '@/lib/types';

// ─── Shared UserProfile Context ──────────────────────────────────────────────
// Avoids duplicate Firestore listeners across sidebar + app-shell + every page.
// Before: 25+ components each opened their own onSnapshot for users/{uid}
// After:  1 subscription at the shell level, consumed via useUserProfile()

interface UserProfileContextValue {
  userProfile: UserProfile | null;
  isLoading: boolean;
}

const UserProfileContext = createContext<UserProfileContextValue | null>(null);

export function UserProfileProvider({ children }: { children: ReactNode }) {
  const { user } = useUser();
  const { firestore } = useFirebase();

  const userProfileRef = useMemoFirebase(
    () => (firestore && user ? doc(firestore, `users/${user.uid}`) : null),
    [firestore, user]
  );
  const { data: userProfile, isLoading } = useDoc<UserProfile>(userProfileRef);

  return (
    <UserProfileContext.Provider value={{ userProfile: userProfile ?? null, isLoading }}>
      {children}
    </UserProfileContext.Provider>
  );
}

/**
 * Consume the shared UserProfile. MUST be used inside a UserProfileProvider.
 * The provider wraps AppShell and the order portal layout.
 */
export function useUserProfile(): UserProfileContextValue {
  const ctx = useContext(UserProfileContext);
  if (!ctx) {
    // FAIL LOUD. A missing provider used to silently return { isLoading: true }
    // forever, freezing /main and /command on skeletons in production
    // (2026-04-14 outage). The provider lives at the root layout — if this
    // throws, something unwrapped that. Fix the tree, do not soften this.
    throw new Error(
      'useUserProfile must be used inside <UserProfileProvider> ' +
      '(it lives at the root layout — see src/app/layout.tsx).'
    );
  }
  return ctx;
}
