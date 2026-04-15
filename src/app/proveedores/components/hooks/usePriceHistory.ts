'use client';
import { collection, query, where, orderBy } from 'firebase/firestore';
import { useFirebase, useMemoFirebase, useCollection } from '@/firebase';
import type { SupplierPrice } from '@/lib/types';

export function usePriceHistory(catalogItemId: string | null) {
  const { firestore } = useFirebase();
  const ref = useMemoFirebase(
    () => (firestore && catalogItemId
      ? query(
          collection(firestore, 'supplierPrices'),
          where('catalogItemId', '==', catalogItemId),
          orderBy('enteredAt', 'asc')
        )
      : null),
    [firestore, catalogItemId]
  );
  return useCollection<SupplierPrice>(ref);
}
