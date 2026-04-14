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
    // Return a loading state instead of throwing — allows pages that render
    // briefly outside the provider (e.g. during auth redirects) to not crash.
    return { userProfile: null, isLoading: true };
  }
  return ctx;
}
