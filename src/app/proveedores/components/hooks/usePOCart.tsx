'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface CartCtx {
  cart: Map<string, number>;
  add: (itemId: string, qty?: number) => void;
  setQty: (itemId: string, qty: number) => void;
  remove: (itemId: string) => void;
  clear: () => void;
  totalItems: number;
}

const Ctx = createContext<CartCtx | null>(null);

export function POCartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Map<string, number>>(() => new Map());

  const add = useCallback((id: string, qty: number = 1) => {
    setCart((m) => {
      const next = new Map(m);
      const curr = next.get(id) ?? 0;
      const nextQty = curr + qty;
      if (nextQty <= 0) next.delete(id);
      else next.set(id, nextQty);
      return next;
    });
  }, []);

  const setQty = useCallback((id: string, qty: number) => {
    setCart((m) => {
      const next = new Map(m);
      if (qty <= 0) next.delete(id);
      else next.set(id, qty);
      return next;
    });
  }, []);

  const remove = useCallback((id: string) => {
    setCart((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
  }, []);

  const clear = useCallback(() => setCart(new Map()), []);

  const totalItems = useMemo(
    () => [...cart.values()].reduce((a, b) => a + b, 0),
    [cart],
  );

  const value = useMemo<CartCtx>(
    () => ({ cart, add, setQty, remove, clear, totalItems }),
    [cart, add, setQty, remove, clear, totalItems],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePOCart() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('usePOCart must be inside <POCartProvider>');
  return ctx;
}
