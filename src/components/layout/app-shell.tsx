'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Sidebar } from './sidebar';
import { MobileTopBar } from './mobile-top-bar';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { PageTransition } from '@/components/ui/page-transition';
import { errorEmitter } from '@/firebase/error-emitter';
import { useToast } from '@/hooks/use-toast';
import { useUserProfile } from '@/context/user-profile-context';

const STORAGE_KEY = 'vidana_sidebar_collapsed';

// Inner shell — runs INSIDE the UserProfileProvider so it can read the shared profile
function AppShellInner({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const { toast } = useToast();
  const router = useRouter();
  const { userProfile } = useUserProfile();

  useEffect(() => {
    setMounted(true);
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'true') setCollapsed(true);
  }, []);

  useEffect(() => {
    const handlePermissionError = () => {
      toast({
        variant: 'destructive',
        title: 'Error de permisos',
        description: 'No tienes permisos para realizar esta acción.',
      });
    };
    errorEmitter.on('permission-error', handlePermissionError);
    return () => {
      errorEmitter.off('permission-error', handlePermissionError);
    };
  }, [toast]);

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY, String(next));
      return next;
    });
  };

  // Redirect customers away from admin routes
  useEffect(() => {
    if (userProfile && userProfile.role === 'customer') {
      router.replace('/order');
    }
  }, [userProfile, router]);

  // If the user is a customer, don't render the admin shell
  if (userProfile?.role === 'customer') {
    return null;
  }

  // Avoid hydration mismatch — render without sidebar state until mounted
  if (!mounted) {
    return (
      <div className="flex h-screen bg-background overflow-hidden">
        <main className="flex-1 overflow-y-auto">
          <ErrorBoundary><PageTransition>{children}</PageTransition></ErrorBoundary>
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Desktop sidebar */}
      <div className="hidden md:flex shrink-0">
        <Sidebar collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
      </div>

      {/* Mobile: top bar + sheet sidebar */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-50 bg-background">
        <MobileTopBar onMenuClick={() => setMobileOpen(true)} />
      </div>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="p-0 w-[80vw] max-w-60">
          <Sidebar collapsed={false} onToggleCollapse={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Main content */}
      <main className="flex-1 overflow-y-auto min-w-0">
        <div className="md:hidden h-12" /> {/* spacer for mobile top bar */}
        <ErrorBoundary>
          <PageTransition>{children}</PageTransition>
        </ErrorBoundary>
      </main>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  // UserProfileProvider lives at the root layout so useUserProfile() is
  // available on every page (including outside the shell during loading).
  return <AppShellInner>{children}</AppShellInner>;
}
