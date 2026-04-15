'use client';

import { useState } from 'react';
import type { CatalogItem } from '@/lib/types';
import { CatalogGrid } from '../shared/CatalogGrid';
import { ComparisonDrawer } from '../shared/ComparisonDrawer';
import { SectionErrorFallback } from '../shared/SectionErrorFallback';
import { ErrorBoundary } from '@/components/ui/error-boundary';

export function CompararTab() {
  const [selected, setSelected] = useState<CatalogItem | null>(null);

  return (
    <ErrorBoundary fallback={<SectionErrorFallback section="la comparación" />}>
      <CatalogGrid mode="read" onCardClick={setSelected} />
      <ComparisonDrawer
        catalogItem={selected}
        open={!!selected}
        onClose={() => setSelected(null)}
      />
    </ErrorBoundary>
  );
}
