'use client';
import { useEffect, useState } from 'react';
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { useFirebase } from '@/firebase';
import { getBestPrice } from '@/lib/price-utils';
import type { SupplierPrice } from '@/lib/types';

export function useBestPrices(catalogItemIds: string[]) {
  const { firestore } = useFirebase();
  const [data, setData] = useState<Map<string, SupplierPrice>>(new Map());
  const [isLoading, setLoading] = useState(true);

  useEffect(() => {
    if (!firestore || catalogItemIds.length === 0) {
      setData(new Map());
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < catalogItemIds.length; i += 30) {
        chunks.push(catalogItemIds.slice(i, i + 30));
      }
      const results = await Promise.all(chunks.map((ids) =>
        getDocs(query(
          collection(firestore, 'supplierPrices'),
          where('catalogItemId', 'in', ids),
          orderBy('enteredAt', 'desc'),
          limit(300)
        ))
      ));
      if (cancelled) return;
      const byItem = new Map<string, SupplierPrice[]>();
      for (const snap of results) {
        for (const d of snap.docs) {
          const p = { id: d.id, ...d.data() } as SupplierPrice;
          const arr = byItem.get(p.catalogItemId) ?? [];
          arr.push(p);
          byItem.set(p.catalogItemId, arr);
        }
      }
      const bestMap = new Map<string, SupplierPrice>();
      for (const [itemId, prices] of byItem) {
        const best = getBestPrice(prices);
        if (best) bestMap.set(itemId, best);
      }
      setData(bestMap);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firestore, catalogItemIds.join(',')]);

  return { data, isLoading };
}
