'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { doc } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import { usePathname } from 'next/navigation';

import { useUser, useFirebase, useMemoFirebase, useDoc } from '@/firebase';
import type { Company } from '@/lib/types';
import { CartProvider } from '@/context/cart-context';
import { useUserProfile } from '@/context/user-profile-context';
import { OrderHeader } from './order-header';
import { BottomTabBar } from './bottom-tab-bar';
import { FlyToCartLayer } from './fly-to-cart';

function OrderLayoutInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const isSignup = pathname === '/order/signup';
  const { user, isLoading: authLoading } = useUser();
  const { firestore } = useFirebase();

  // Read shared userProfile (1 listener for the whole portal instead of 1 per page)
  const { userProfile, isLoading: profileLoading } = useUserProfile();

  const companyDocRef = useMemoFirebase(
    () =>
      !isSignup && firestore && userProfile?.companyId
        ? doc(firestore, `companies/${userProfile.companyId}`)
        : null,
    [isSignup, firestore, userProfile?.companyId]
  );
  const { data: company } = useDoc<Company>(companyDocRef);

  // Auth guard — redirect non-customers to /selection
  useEffect(() => {
    if (isSignup || authLoading || profileLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (userProfile && userProfile.role !== 'customer') {
      router.replace('/selection');
    }
  }, [isSignup, authLoading, profileLoading, user, userProfile, router]);

  // Signup page is standalone — render children without the order shell
  if (isSignup) {
    return <>{children}</>;
  }

  // Loading state
  if (authLoading || profileLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#FAFAFA]">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  // Not authenticated or wrong role — render nothing while redirecting
  if (!user || (userProfile && userProfile.role !== 'customer')) {
    return null;
  }

  const companyName = company?.portalDisplayName ?? company?.name ?? '';

  return (
    <CartProvider>
      <div className="flex flex-col min-h-screen bg-background">
        <OrderHeader
          companyName={companyName}
          operatingHours={company?.operatingHours}
          estimatedPrepTime={company?.estimatedPrepTime}
        />

        {/* White content card */}
        <main className="flex flex-col flex-1 pb-20 md:pb-6 max-w-5xl mx-auto w-full px-3 md:px-4">
          <div className="flex flex-col flex-1 bg-white rounded-2xl shadow-xl overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="flex flex-col flex-1"
            >
              {children}
            </motion.div>
          </AnimatePresence>
          </div>
        </main>

        {/* Mobile bottom tab bar */}
        <BottomTabBar />

        {/* §9.2 Fly-to-cart animation layer */}
        <FlyToCartLayer />
      </div>
    </CartProvider>
  );
}

export function OrderLayout({ children }: { children: React.ReactNode }) {
  // UserProfileProvider lives at the root layout so useUserProfile() is
  // available on every page (including outside the shell during loading).
  return <OrderLayoutInner>{children}</OrderLayoutInner>;
}
