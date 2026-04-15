'use client';

import { useState } from 'react';
import { POCartProvider, usePOCart } from '../hooks/usePOCart';
import { CatalogGrid } from '../shared/CatalogGrid';
import { ComparisonDrawer } from '../shared/ComparisonDrawer';
import { POBuilder } from '../shared/POBuilder';
import { SectionErrorFallback } from '../shared/SectionErrorFallback';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { Button } from '@/components/ui/button';
import { ShoppingCart } from 'lucide-react';
import type { CatalogItem } from '@/lib/types';

export function NuevaOrdenTab() {
  return (
    <ErrorBoundary fallback={<SectionErrorFallback section="la nueva orden" />}>
      <POCartProvider>
        <Inner />
      </POCartProvider>
    </ErrorBoundary>
  );
}

function Inner() {
  const [step, setStep] = useState<'browse' | 'builder'>('browse');
  const [drawerItem, setDrawerItem] = useState<CatalogItem | null>(null);
  const cart = usePOCart();

  if (step === 'builder') {
    return <POBuilder onBack={() => setStep('browse')} />;
  }

  return (
    <div className="relative">
      <CatalogGrid
        mode="add"
        onCardClick={setDrawerItem}
        cart={cart.cart}
        onQuantityChange={cart.setQty}
        onAdd={cart.add}
      />
      <ComparisonDrawer
        catalogItem={drawerItem}
        open={!!drawerItem}
        onClose={() => setDrawerItem(null)}
        onAddToOrder={(id) => {
          cart.add(id);
          setDrawerItem(null);
        }}
      />
      {cart.totalItems > 0 && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-4 rounded-xl bg-foreground px-4 py-3 text-background shadow-lg">
          <ShoppingCart className="h-5 w-5" />
          <div>
            <div className="text-[10px] uppercase opacity-60">Orden</div>
            <div className="font-mono font-bold">{cart.totalItems} items</div>
          </div>
          <Button variant="secondary" onClick={() => setStep('builder')}>
            Ver orden →
          </Button>
        </div>
      )}
    </div>
  );
}
